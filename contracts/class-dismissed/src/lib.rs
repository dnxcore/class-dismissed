#![no_std]
//! Class Dismissed: prepaid course fees that refund themselves when the classes stop.
//!
//! The contract holds every family's fee for a term. It pays the teacher one week at a time, and
//! only for a week in which the teacher opened a class and enough paid students checked in. After
//! two weeks with no class opened, or once the term is over, anyone can send every family its
//! unearned share back in a single transaction.
//!
//! There is no admin, no upgrade and no way to take money out other than these rules.
//!
//! For a Solidity reader: `require_auth` plays the role of `msg.sender` checks, except that the
//! signer does not have to be whoever pays the transaction fee. That is what lets a student check
//! in for free.

mod events;
mod storage;
mod types;

#[cfg(test)]
mod test;
#[cfg(all(test, feature = "wasm-tests"))]
mod test_wasm;

use soroban_sdk::{contract, contractimpl, token::TokenClient, Address, Env};

pub use types::{Error, Family, Progress, Term, View};

/// A refund of this many families fits in one transaction. Measured on testnet; see the README.
pub const MAX_FAMILIES: u32 = 40;
pub const MAX_WEEKS: u32 = 52;
pub const MAX_MAKEUP_WEEKS: u32 = 8;
pub const MIN_WEEK_SECONDS: u64 = 10;
pub const MAX_WEEK_SECONDS: u64 = 31 * 24 * 60 * 60;
pub const MAX_NAME_BYTES: u32 = 64;
/// Weeks with no class after which the unearned fees can be sent back.
pub const LAPSE_WEEKS: u64 = 2;

#[contract]
pub struct ClassDismissed;

#[contractimpl]
impl ClassDismissed {
    /// The teacher sets out a term. Returns its number.
    pub fn create_term(env: Env, term: Term) -> Result<u32, Error> {
        term.teacher.require_auth();
        let valid = (1..=MAX_WEEKS).contains(&term.weeks)
            && term.makeup_weeks <= MAX_MAKEUP_WEEKS
            && (MIN_WEEK_SECONDS..=MAX_WEEK_SECONDS).contains(&term.week_seconds)
            && term.start > env.ledger().timestamp()
            && term.fee > 0
            && term.fee % i128::from(term.weeks) == 0
            && term.fee.checked_mul(i128::from(MAX_FAMILIES)).is_some()
            && (1..=100).contains(&term.quorum_percent)
            && !term.name.is_empty()
            && term.name.len() <= MAX_NAME_BYTES
            && term
                .start
                .checked_add(u64::from(MAX_WEEKS + MAX_MAKEUP_WEEKS) * MAX_WEEK_SECONDS)
                .is_some();
        if !valid {
            return Err(Error::BadTerm);
        }
        // A classic asset can only be received by an account that has opted in (a "trustline").
        // Refuse now, before any family pays, rather than at the first payday.
        if TokenClient::new(&env, &term.token)
            .try_balance(&term.teacher)
            .is_err()
        {
            return Err(Error::TeacherCannotBePaid);
        }
        let id = storage::add_term(&env, &term);
        events::TermCreated {
            term: id,
            teacher: term.teacher,
        }
        .publish(&env);
        Ok(id)
    }

    /// A parent pays the whole fee into the contract and names the key their child checks in with.
    /// Returns the family's number on the roster.
    pub fn join(env: Env, id: u32, parent: Address, student: Address) -> Result<u32, Error> {
        parent.require_auth();
        let term = storage::term(&env, id)?;
        if env.ledger().timestamp() >= term.start {
            return Err(Error::EnrolmentClosed);
        }
        let mut roster = storage::roster(&env, id)?;
        if roster.len() >= MAX_FAMILIES {
            return Err(Error::TermFull);
        }
        if roster.iter().any(|family| family.student == student) {
            return Err(Error::StudentTaken);
        }
        let number = roster.len();
        roster.push_back(Family {
            parent: parent.clone(),
            student,
        });
        let mut progress = storage::progress(&env, id)?;
        progress.attendance.push_back(0);
        storage::set_roster(&env, id, &roster);
        storage::set_progress(&env, id, &progress);
        TokenClient::new(&env, &term.token).transfer(
            &parent,
            env.current_contract_address(),
            &term.fee,
        );
        events::Joined {
            term: id,
            family: number,
        }
        .publish(&env);
        Ok(number)
    }

    /// The teacher says this week's class is happening. Returns the week, counted from 0.
    pub fn open_class(env: Env, id: u32) -> Result<u32, Error> {
        let term = storage::term(&env, id)?;
        term.teacher.require_auth();
        let mut progress = storage::progress(&env, id)?;
        if progress.dismissed {
            return Err(Error::Dismissed);
        }
        let now = env.ledger().timestamp();
        let week = week_at(&term, now)?;
        if now >= lapses_at(&term, &progress) {
            return Err(Error::TermLapsed);
        }
        if progress.opened & bit(week) != 0 {
            return Err(Error::AlreadyOpened);
        }
        if progress.passed.count_ones() >= term.weeks {
            return Err(Error::AllWeeksEarned);
        }
        progress.opened |= bit(week);
        storage::set_progress(&env, id, &progress);
        events::ClassOpened { term: id, week }.publish(&env);
        Ok(week)
    }

    /// A student says they are in this week's class. It needs the student's signature, but not
    /// their money: anyone can send the transaction and pay its fee.
    ///
    /// Returns true if enough students are now in for the week to be paid.
    pub fn check_in(env: Env, id: u32, family: u32) -> Result<bool, Error> {
        let term = storage::term(&env, id)?;
        let roster = storage::roster(&env, id)?;
        let student = roster.get(family).ok_or(Error::FamilyNotFound)?.student;
        student.require_auth();
        let mut progress = storage::progress(&env, id)?;
        if progress.dismissed {
            return Err(Error::Dismissed);
        }
        let week = week_at(&term, env.ledger().timestamp())?;
        if progress.opened & bit(week) == 0 {
            return Err(Error::ClassNotOpen);
        }
        let attended = progress.attendance.get_unchecked(family);
        if attended & bit(week) != 0 {
            return Err(Error::AlreadyCheckedIn);
        }
        progress.attendance.set(family, attended | bit(week));

        let present = progress
            .attendance
            .iter()
            .filter(|weeks| weeks & bit(week) != 0)
            .count() as u32;
        if present >= needed(&term, roster.len()) && progress.passed.count_ones() < term.weeks {
            progress.passed |= bit(week);
        }
        let week_passed = progress.passed & bit(week) != 0;
        storage::set_progress(&env, id, &progress);
        events::CheckedIn {
            term: id,
            family,
            week,
            week_passed,
        }
        .publish(&env);
        Ok(week_passed)
    }

    /// Pays the teacher for every earned week not yet paid. Anyone can call it: the money can only
    /// go to the teacher. Returns the amount.
    pub fn release(env: Env, id: u32) -> Result<i128, Error> {
        let term = storage::term(&env, id)?;
        let mut progress = storage::progress(&env, id)?;
        let weeks = progress.passed.count_ones() - progress.released_weeks;
        let amount = weekly_fee(&term) * i128::from(weeks) * i128::from(progress.attendance.len());
        if amount == 0 {
            return Err(Error::NothingToPay);
        }
        progress.released_weeks += weeks;
        storage::set_progress(&env, id, &progress);
        TokenClient::new(&env, &term.token).transfer(
            &env.current_contract_address(),
            &term.teacher,
            &amount,
        );
        events::WeeksPaid {
            term: id,
            weeks,
            amount,
        }
        .publish(&env);
        Ok(amount)
    }

    /// Class dismissed: ends the term and sends every family its unearned share, all in this one
    /// transaction. Allowed once two weeks have passed with no class, or the term is over.
    ///
    /// Any parent can press it. So can anyone else, because the money can only go to the families,
    /// and to the teacher for weeks already earned. Returns the total sent to families.
    ///
    /// A family whose account cannot take the token does not block the others: its share stays in
    /// the contract until someone calls `claim`.
    pub fn dismiss(env: Env, id: u32) -> Result<i128, Error> {
        let term = storage::term(&env, id)?;
        let roster = storage::roster(&env, id)?;
        let mut progress = storage::progress(&env, id)?;
        if progress.dismissed {
            return Err(Error::Dismissed);
        }
        if env.ledger().timestamp() < refund_at(&term, &progress) {
            return Err(Error::TooEarly);
        }
        progress.dismissed = true;

        let token = TokenClient::new(&env, &term.token);
        let here = env.current_contract_address();
        let earned = progress.passed.count_ones();

        // Weeks the teacher earned but was not yet paid for. If the payment fails they stay
        // unpaid, and `release` can be called for them later.
        let due = earned - progress.released_weeks;
        let amount = weekly_fee(&term) * i128::from(due) * i128::from(roster.len());
        if amount > 0 && token.try_transfer(&here, &term.teacher, &amount).is_ok() {
            progress.released_weeks = earned;
            events::WeeksPaid {
                term: id,
                weeks: due,
                amount,
            }
            .publish(&env);
        }

        let refund = refund_per_family(&term, &progress);
        let mut refunded = 0;
        if refund > 0 {
            for (number, family) in roster.iter().enumerate() {
                if token.try_transfer(&here, &family.parent, &refund).is_ok() {
                    refunded += refund;
                } else {
                    progress.owed |= bit(number as u32);
                }
            }
        }
        storage::set_progress(&env, id, &progress);
        events::Dismissed {
            term: id,
            refunded,
            owed: progress.owed,
        }
        .publish(&env);
        Ok(refunded)
    }

    /// Sends a refund that could not be delivered during `dismiss`. Anyone can call it: the money
    /// can only go to that family's parent.
    pub fn claim(env: Env, id: u32, family: u32) -> Result<i128, Error> {
        let term = storage::term(&env, id)?;
        let parent = storage::roster(&env, id)?
            .get(family)
            .ok_or(Error::FamilyNotFound)?
            .parent;
        let mut progress = storage::progress(&env, id)?;
        if progress.owed & bit(family) == 0 {
            return Err(Error::NothingToPay);
        }
        progress.owed &= !bit(family);
        let amount = refund_per_family(&term, &progress);
        storage::set_progress(&env, id, &progress);
        TokenClient::new(&env, &term.token).transfer(
            &env.current_contract_address(),
            &parent,
            &amount,
        );
        events::Claimed {
            term: id,
            family,
            amount,
        }
        .publish(&env);
        Ok(amount)
    }

    pub fn view(env: Env, id: u32) -> Result<View, Error> {
        let term = storage::term(&env, id)?;
        let families = storage::roster(&env, id)?;
        let progress = storage::progress(&env, id)?;
        Ok(View {
            needed: needed(&term, families.len()),
            refund_at: refund_at(&term, &progress),
            now: env.ledger().timestamp(),
            term,
            families,
            progress,
        })
    }

    pub fn term_count(env: Env) -> u32 {
        storage::count(&env)
    }
}

fn bit(n: u32) -> u64 {
    1 << n
}

/// The week the clock is in, counted from 0, if the term is running.
fn week_at(term: &Term, now: u64) -> Result<u32, Error> {
    if now < term.start {
        return Err(Error::NotStarted);
    }
    let week = (now - term.start) / term.week_seconds;
    if week >= u64::from(term.weeks + term.makeup_weeks) {
        return Err(Error::TermOver);
    }
    Ok(week as u32)
}

/// Two full weeks after the last week that had a class, or after the start if none did.
fn lapses_at(term: &Term, progress: &Progress) -> u64 {
    let weeks_up_to_last_class = u64::from(64 - progress.opened.leading_zeros());
    term.start + (weeks_up_to_last_class + LAPSE_WEEKS) * term.week_seconds
}

/// When the unearned fees can be sent back: at the lapse or the end of the term, whichever first.
fn refund_at(term: &Term, progress: &Progress) -> u64 {
    let ends_at = term.start + u64::from(term.weeks + term.makeup_weeks) * term.week_seconds;
    ends_at.min(lapses_at(term, progress))
}

/// Check-ins that pay a week: the quorum share of the roster, rounded up, and never zero.
fn needed(term: &Term, families: u32) -> u32 {
    (families * term.quorum_percent).div_ceil(100).max(1)
}

fn weekly_fee(term: &Term) -> i128 {
    term.fee / i128::from(term.weeks)
}

/// What each family gets back: the fee for every week that was not earned.
fn refund_per_family(term: &Term, progress: &Progress) -> i128 {
    weekly_fee(term) * i128::from(term.weeks - progress.passed.count_ones())
}
