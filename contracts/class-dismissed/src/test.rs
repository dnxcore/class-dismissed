extern crate std;

use std::vec::Vec;

use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, IssuerFlags, Ledger as _, StellarAssetIssuer,
    },
    token::{StellarAssetClient, TokenClient},
    Address, Env, String,
};

use crate::{
    storage::{Key, DAY},
    ClassDismissed, ClassDismissedClient, Error, Term, MAX_FAMILIES,
};

const START: u64 = 1_800_000_000;
const WEEK: u64 = 7 * 24 * 60 * 60;
const DOLLAR: i128 = 10_000_000;
const FEE: i128 = 80 * DOLLAR;
const ACCOUNT_WITHOUT_TRUSTLINE: &str = "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ";
const WEEKLY: i128 = 10 * DOLLAR;

struct Setup<'a> {
    env: Env,
    contract: ClassDismissedClient<'a>,
    cash: TokenClient<'a>,
    minter: StellarAssetClient<'a>,
    issuer: StellarAssetIssuer,
    teacher: Address,
}

struct Family {
    parent: Address,
    student: Address,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START - WEEK);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let contract = env.register(ClassDismissed, ());
    Setup {
        contract: ClassDismissedClient::new(&env, &contract),
        cash: TokenClient::new(&env, &asset.address()),
        minter: StellarAssetClient::new(&env, &asset.address()),
        issuer: asset.issuer(),
        teacher: Address::generate(&env),
        env,
    }
}

impl Setup<'_> {
    /// Eight paid weeks of a week each, no make-up weeks, half the families needed.
    fn term(&self) -> Term {
        Term {
            teacher: self.teacher.clone(),
            token: self.cash.address.clone(),
            name: String::from_str(&self.env, "Class 10 maths"),
            fee: FEE,
            weeks: 8,
            makeup_weeks: 0,
            week_seconds: WEEK,
            start: START,
            quorum_percent: 50,
        }
    }

    fn create(&self, term: &Term) -> u32 {
        self.contract.create_term(term)
    }

    fn family(&self, id: u32) -> Family {
        let family = Family {
            parent: Address::generate(&self.env),
            student: Address::generate(&self.env),
        };
        self.minter.mint(&family.parent, &FEE);
        self.contract.join(&id, &family.parent, &family.student);
        family
    }

    fn families(&self, id: u32, n: u32) -> Vec<Family> {
        (0..n).map(|_| self.family(id)).collect()
    }

    /// Moves the clock.
    fn at(&self, time: u64) {
        self.env.ledger().set_timestamp(time);
        // The test host also meters its own bookkeeping (diagnostics, recorded signatures) and runs
        // out of that in a refund to dozens of families. Lifting the host's CPU budget leaves the
        // network's per-transaction resource limits in force: those are checked after every call.
        self.env.cost_estimate().budget().reset_unlimited();
    }

    /// Moves the clock to a day into week `week`, counted from 0.
    fn go_to_week(&self, week: u64) {
        self.at(START + week * WEEK + 86_400);
    }

    /// The teacher opens this week's class and the first `present` students check in.
    fn class(&self, id: u32, week: u64, present: u32) {
        self.go_to_week(week);
        self.contract.open_class(&id);
        for family in 0..present {
            self.contract.check_in(&id, &family);
        }
    }

    fn pot(&self) -> i128 {
        self.cash.balance(&self.contract.address)
    }
}

#[test]
fn a_parent_pays_the_whole_fee_into_the_contract() {
    let s = setup();
    let id = s.create(&s.term());
    let family = s.family(id);

    assert_eq!(s.cash.balance(&family.parent), 0);
    assert_eq!(s.pot(), FEE);
    let view = s.contract.view(&id);
    assert_eq!(view.families.len(), 1);
    assert_eq!(view.families.get(0).unwrap().student, family.student);
    assert_eq!(view.needed, 1);
}

#[test]
fn a_nonsense_term_is_refused() {
    let s = setup();
    let good = s.term();
    let bad = [
        Term {
            weeks: 0,
            ..good.clone()
        },
        Term {
            weeks: 53,
            fee: 53 * DOLLAR,
            ..good.clone()
        },
        Term {
            makeup_weeks: 9,
            ..good.clone()
        },
        Term {
            week_seconds: 9,
            ..good.clone()
        },
        Term {
            fee: 0,
            ..good.clone()
        },
        // Would leave dust behind every week.
        Term {
            fee: FEE + 1,
            ..good.clone()
        },
        Term {
            fee: i128::MAX - 7,
            ..good.clone()
        },
        Term {
            start: START - WEEK,
            ..good.clone()
        },
        Term {
            start: u64::MAX,
            ..good.clone()
        },
        Term {
            quorum_percent: 0,
            ..good.clone()
        },
        Term {
            quorum_percent: 101,
            ..good.clone()
        },
        Term {
            name: String::from_str(&s.env, ""),
            ..good.clone()
        },
    ];
    for term in bad {
        assert_eq!(
            s.contract.try_create_term(&term),
            Err(Ok(Error::BadTerm)),
            "{term:?}"
        );
    }
    assert_eq!(s.contract.term_count(), 0);
}

#[test]
fn a_teacher_who_could_never_be_paid_cannot_open_a_term() {
    let s = setup();
    // An account with no trustline for the token. Contract addresses need none, so make a classic
    // account address.
    let teacher = Address::from_str(&s.env, ACCOUNT_WITHOUT_TRUSTLINE);
    let term = Term {
        teacher,
        ..s.term()
    };
    assert_eq!(
        s.contract.try_create_term(&term),
        Err(Ok(Error::TeacherCannotBePaid))
    );
}

#[test]
fn enrolment_closes_when_the_first_week_begins() {
    let s = setup();
    let id = s.create(&s.term());
    s.at(START);
    let parent = Address::generate(&s.env);
    s.minter.mint(&parent, &FEE);

    let result = s
        .contract
        .try_join(&id, &parent, &Address::generate(&s.env));
    assert_eq!(result, Err(Ok(Error::EnrolmentClosed)));
    assert_eq!(s.cash.balance(&parent), FEE);
}

#[test]
fn one_student_key_cannot_stand_for_two_families() {
    let s = setup();
    let id = s.create(&s.term());
    let first = s.family(id);
    let parent = Address::generate(&s.env);
    s.minter.mint(&parent, &FEE);

    let result = s.contract.try_join(&id, &parent, &first.student);
    assert_eq!(result, Err(Ok(Error::StudentTaken)));
}

#[test]
fn a_parent_with_too_little_money_does_not_join() {
    let s = setup();
    let id = s.create(&s.term());
    let parent = Address::generate(&s.env);
    s.minter.mint(&parent, &(FEE - 1));

    assert!(s
        .contract
        .try_join(&id, &parent, &Address::generate(&s.env))
        .is_err());
    assert_eq!(s.contract.view(&id).families.len(), 0);
    assert_eq!(s.pot(), 0);
}

#[test]
fn a_term_stops_at_the_size_one_refund_can_carry() {
    let s = setup();
    let id = s.create(&s.term());
    s.families(id, MAX_FAMILIES);
    let parent = Address::generate(&s.env);
    s.minter.mint(&parent, &FEE);

    let result = s
        .contract
        .try_join(&id, &parent, &Address::generate(&s.env));
    assert_eq!(result, Err(Ok(Error::TermFull)));
}

#[test]
fn a_week_is_paid_only_after_class_opened_and_enough_students_checked_in() {
    let s = setup();
    let id = s.create(&s.term());
    s.families(id, 5);

    // Before the first week there is nothing to open and nothing to check in to.
    assert_eq!(s.contract.try_open_class(&id), Err(Ok(Error::NotStarted)));

    s.go_to_week(0);
    assert_eq!(
        s.contract.try_check_in(&id, &0),
        Err(Ok(Error::ClassNotOpen))
    );
    s.contract.open_class(&id);
    assert_eq!(s.contract.try_release(&id), Err(Ok(Error::NothingToPay)));

    // Half of five families, rounded up, is three.
    assert!(!s.contract.check_in(&id, &0));
    assert!(!s.contract.check_in(&id, &1));
    assert_eq!(s.contract.try_release(&id), Err(Ok(Error::NothingToPay)));
    assert!(s.contract.check_in(&id, &2));

    assert_eq!(s.cash.balance(&s.teacher), 0);
    assert_eq!(s.contract.release(&id), 5 * WEEKLY);
    assert_eq!(s.cash.balance(&s.teacher), 5 * WEEKLY);
    assert_eq!(s.pot(), 5 * FEE - 5 * WEEKLY);
    // Latecomers still count as present, and the week is not paid twice.
    assert!(s.contract.check_in(&id, &3));
    assert_eq!(s.contract.try_release(&id), Err(Ok(Error::NothingToPay)));
}

#[test]
fn a_student_checks_in_once_a_week_and_only_for_the_week_that_is_on() {
    let s = setup();
    let id = s.create(&s.term());
    s.families(id, 2);
    s.class(id, 0, 1);

    assert_eq!(
        s.contract.try_check_in(&id, &0),
        Err(Ok(Error::AlreadyCheckedIn))
    );
    assert_eq!(
        s.contract.try_check_in(&id, &2),
        Err(Ok(Error::FamilyNotFound))
    );
    assert_eq!(
        s.contract.try_open_class(&id),
        Err(Ok(Error::AlreadyOpened))
    );
    // Once the week has passed, last week's class cannot be checked in to.
    s.go_to_week(1);
    assert_eq!(
        s.contract.try_check_in(&id, &1),
        Err(Ok(Error::ClassNotOpen))
    );
}

#[test]
fn only_the_teacher_opens_a_class_and_only_the_student_checks_in() {
    let s = setup();
    let id = s.create(&s.term());
    let families = s.families(id, 2);
    s.go_to_week(0);

    s.contract.open_class(&id);
    assert_eq!(s.env.auths()[0].0, s.teacher);
    s.contract.check_in(&id, &1);
    assert_eq!(s.env.auths()[0].0, families[1].student);

    // With no signatures at all, neither goes through.
    s.env.set_auths(&[]);
    assert!(s.contract.try_check_in(&id, &0).is_err());
    s.at(START + WEEK);
    assert!(s.contract.try_open_class(&id).is_err());
}

#[test]
fn six_weeks_taught_then_silence_refunds_every_family_in_one_call() {
    let s = setup();
    let id = s.create(&s.term());
    let families = s.families(id, 30);
    for week in 0..6 {
        s.class(id, week, 20);
        s.contract.release(&id);
    }
    assert_eq!(s.pot(), 30 * 2 * WEEKLY);

    // Week 7 goes by with no class, then week 8. One second before the two weeks are up is too
    // early.
    s.at(START + 8 * WEEK - 1);
    assert_eq!(s.contract.try_dismiss(&id), Err(Ok(Error::TooEarly)));
    s.at(START + 8 * WEEK);
    // Nobody has to sign it: with the mocked signatures switched off it still goes through.
    s.env.set_auths(&[]);
    assert_eq!(s.contract.dismiss(&id), 30 * 2 * WEEKLY);

    for family in &families {
        assert_eq!(s.cash.balance(&family.parent), 2 * WEEKLY);
    }
    assert_eq!(s.cash.balance(&s.teacher), 30 * 6 * WEEKLY);
    assert_eq!(s.pot(), 0);
    let view = s.contract.view(&id);
    assert_eq!(view.progress.opened, 0b0011_1111);
    assert_eq!(view.progress.passed, 0b0011_1111);
    assert!(view.progress.dismissed);
    assert_eq!(view.progress.owed, 0);
}

#[test]
fn a_dismissed_term_is_over_for_good() {
    let s = setup();
    let id = s.create(&s.term());
    s.families(id, 2);
    s.go_to_week(2);
    s.contract.dismiss(&id);

    assert_eq!(s.contract.try_dismiss(&id), Err(Ok(Error::Dismissed)));
    assert_eq!(s.contract.try_open_class(&id), Err(Ok(Error::Dismissed)));
    assert_eq!(s.contract.try_check_in(&id, &0), Err(Ok(Error::Dismissed)));
    assert_eq!(s.contract.try_release(&id), Err(Ok(Error::NothingToPay)));
    assert_eq!(s.contract.try_claim(&id, &0), Err(Ok(Error::NothingToPay)));
}

#[test]
fn a_teacher_who_never_starts_refunds_in_full_after_two_weeks() {
    let s = setup();
    let id = s.create(&s.term());
    let families = s.families(id, 3);
    assert_eq!(s.contract.view(&id).refund_at, START + 2 * WEEK);

    s.at(START + 2 * WEEK - 1);
    assert_eq!(s.contract.try_dismiss(&id), Err(Ok(Error::TooEarly)));
    s.at(START + 2 * WEEK);
    s.contract.dismiss(&id);

    for family in &families {
        assert_eq!(s.cash.balance(&family.parent), FEE);
    }
    assert_eq!(s.cash.balance(&s.teacher), 0);
}

#[test]
fn each_class_restarts_the_two_week_clock() {
    let s = setup();
    let id = s.create(&s.term());
    s.families(id, 2);

    s.class(id, 0, 1);
    assert_eq!(s.contract.view(&id).refund_at, START + 3 * WEEK);
    // One missed week is not enough.
    s.class(id, 2, 1);
    assert_eq!(s.contract.view(&id).refund_at, START + 5 * WEEK);
    s.go_to_week(4);
    assert_eq!(s.contract.try_dismiss(&id), Err(Ok(Error::TooEarly)));
}

#[test]
fn after_two_weeks_with_no_class_the_teacher_cannot_reopen() {
    let s = setup();
    let id = s.create(&s.term());
    s.families(id, 2);
    s.class(id, 0, 1);

    // Nobody has pressed the button yet. The teacher still cannot get ahead of it.
    s.at(START + 3 * WEEK);
    assert_eq!(s.contract.try_open_class(&id), Err(Ok(Error::TermLapsed)));
    assert_eq!(s.contract.dismiss(&id), 2 * 7 * WEEKLY);
}

#[test]
fn a_week_with_too_few_students_holds_its_money_without_starting_the_clock() {
    let s = setup();
    let id = s.create(&s.term());
    let families = s.families(id, 4);
    // Week 1 passes, weeks 2 and 3 are opened but only one student of four turns up.
    s.class(id, 0, 2);
    s.class(id, 1, 1);
    s.class(id, 2, 1);
    s.contract.release(&id);
    assert_eq!(s.cash.balance(&s.teacher), 4 * WEEKLY);

    // The teacher is still teaching, so no refund yet, and the held money stays in the contract.
    s.go_to_week(3);
    assert_eq!(s.contract.try_dismiss(&id), Err(Ok(Error::TooEarly)));
    assert_eq!(s.pot(), 4 * 7 * WEEKLY);

    // Skipping class earns a student nothing early. When the term is over, what was never earned
    // goes back.
    for week in 3..8 {
        s.class(id, week, 2);
    }
    s.at(START + 8 * WEEK);
    s.contract.dismiss(&id);
    for family in &families {
        assert_eq!(s.cash.balance(&family.parent), 2 * WEEKLY);
    }
    assert_eq!(s.cash.balance(&s.teacher), 4 * 6 * WEEKLY);
    assert_eq!(s.pot(), 0);
}

#[test]
fn a_make_up_class_earns_a_held_week_but_never_an_extra_one() {
    let s = setup();
    let term = Term {
        weeks: 2,
        makeup_weeks: 2,
        fee: 2 * WEEKLY,
        ..s.term()
    };
    let id = s.create(&term);
    let family = s.family(id);
    s.minter.burn(&family.parent, &(FEE - 2 * WEEKLY));

    s.class(id, 0, 0); // nobody turned up
    s.class(id, 1, 1);
    s.class(id, 2, 1); // the make-up class
    assert_eq!(s.contract.release(&id), 2 * WEEKLY);
    s.go_to_week(3);
    assert_eq!(
        s.contract.try_open_class(&id),
        Err(Ok(Error::AllWeeksEarned))
    );
    s.at(START + 4 * WEEK);
    assert_eq!(s.contract.try_open_class(&id), Err(Ok(Error::TermOver)));

    assert_eq!(s.contract.dismiss(&id), 0);
    assert_eq!(s.cash.balance(&s.teacher), 2 * WEEKLY);
    assert_eq!(s.cash.balance(&family.parent), 0);
}

#[test]
fn earned_weeks_the_teacher_never_collected_are_paid_on_dismissal() {
    let s = setup();
    let id = s.create(&s.term());
    s.families(id, 2);
    s.class(id, 0, 1);
    s.class(id, 1, 1);

    s.go_to_week(4);
    s.contract.dismiss(&id);
    assert_eq!(s.cash.balance(&s.teacher), 2 * 2 * WEEKLY);
    assert_eq!(s.pot(), 0);
}

#[test]
fn a_family_that_cannot_receive_does_not_block_the_others() {
    let s = setup();
    s.issuer.set_flag(IssuerFlags::RevocableFlag);
    let id = s.create(&s.term());
    let families = s.families(id, 3);
    s.minter.set_authorized(&families[1].parent, &false);

    s.go_to_week(2);
    assert_eq!(s.contract.dismiss(&id), 2 * FEE);
    assert_eq!(s.cash.balance(&families[0].parent), FEE);
    assert_eq!(s.cash.balance(&families[2].parent), FEE);
    assert_eq!(s.contract.view(&id).progress.owed, 0b010);
    assert_eq!(s.pot(), FEE);

    // Still unable: the money stays put and stays claimable.
    assert!(s.contract.try_claim(&id, &1).is_err());
    s.minter.set_authorized(&families[1].parent, &true);
    assert_eq!(s.contract.claim(&id, &1), FEE);
    assert_eq!(s.cash.balance(&families[1].parent), FEE);
    assert_eq!(s.pot(), 0);
    assert_eq!(s.contract.try_claim(&id, &1), Err(Ok(Error::NothingToPay)));
}

#[test]
fn a_teacher_who_cannot_receive_does_not_block_the_refund() {
    let s = setup();
    s.issuer.set_flag(IssuerFlags::RevocableFlag);
    let id = s.create(&s.term());
    let families = s.families(id, 2);
    s.class(id, 0, 1);
    s.minter.set_authorized(&s.teacher, &false);

    s.go_to_week(3);
    assert_eq!(s.contract.dismiss(&id), 2 * 7 * WEEKLY);
    assert_eq!(s.cash.balance(&families[0].parent), 7 * WEEKLY);
    // The teacher's earned week waits for them.
    assert_eq!(s.pot(), 2 * WEEKLY);
    s.minter.set_authorized(&s.teacher, &true);
    assert_eq!(s.contract.release(&id), 2 * WEEKLY);
    assert_eq!(s.pot(), 0);
}

#[test]
fn one_terms_money_is_not_anothers() {
    let s = setup();
    let first = s.create(&s.term());
    let second = s.create(&s.term());
    s.families(first, 2);
    s.families(second, 3);

    s.go_to_week(2);
    s.contract.dismiss(&first);
    assert_eq!(s.pot(), 3 * FEE);
    s.contract.dismiss(&second);
    assert_eq!(s.pot(), 0);
}

/// Runs many different terms, week by week, and checks that not a unit is ever lost or made.
#[test]
fn every_path_pays_out_exactly_what_was_paid_in() {
    let mut seed = 0x2545_f491_u64;
    let mut random = move |below: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed % below
    };
    for _ in 0..60 {
        let s = setup();
        s.env.cost_estimate().disable_resource_limits();
        let weeks = 1 + random(6) as u32;
        let makeup_weeks = random(3) as u32;
        let families = 1 + random(6) as u32;
        let term = Term {
            weeks,
            makeup_weeks,
            fee: i128::from(weeks) * WEEKLY,
            quorum_percent: 1 + random(100) as u32,
            ..s.term()
        };
        let id = s.create(&term);
        let parents: Vec<Address> = s
            .families(id, families)
            .iter()
            .map(|family| family.parent.clone())
            .collect();
        let paid_in = i128::from(families) * term.fee;
        let already = i128::from(families) * (FEE - term.fee);

        for week in 0..u64::from(weeks + makeup_weeks) {
            s.go_to_week(week);
            if random(3) == 0 || s.contract.try_open_class(&id).is_err() {
                continue;
            }
            for family in 0..families {
                if random(2) == 0 {
                    s.contract.check_in(&id, &family);
                }
            }
            if random(2) == 0 {
                let _ = s.contract.try_release(&id);
            }
        }
        s.at(START + 100 * WEEK.max(term.week_seconds));
        let refunded = s.contract.dismiss(&id);

        let view = s.contract.view(&id);
        let earned = i128::from(view.progress.passed.count_ones());
        assert!(earned <= i128::from(weeks));
        assert_eq!(view.progress.passed & !view.progress.opened, 0);
        let to_teacher = s.cash.balance(&s.teacher);
        assert_eq!(to_teacher, i128::from(families) * earned * WEEKLY);
        assert_eq!(to_teacher + refunded, paid_in);
        let returned: i128 = parents.iter().map(|p| s.cash.balance(p)).sum();
        assert_eq!(returned - already, refunded);
        assert_eq!(s.pot(), 0);
    }
}

#[test]
fn a_demo_term_with_minute_long_weeks_follows_the_same_rules() {
    let s = setup();
    let term = Term {
        week_seconds: 60,
        ..s.term()
    };
    let id = s.create(&term);
    s.families(id, 2);
    s.at(START);
    assert_eq!(s.contract.open_class(&id), 0);
    s.at(START + 59);
    s.contract.check_in(&id, &0);
    s.at(START + 60);
    assert_eq!(s.contract.open_class(&id), 1);
    s.at(START + 4 * 60);
    s.contract.dismiss(&id);
}

#[test]
fn a_terms_storage_outlives_the_last_write_by_120_days() {
    let s = setup();
    let id = s.create(&s.term());
    s.families(id, 2);
    s.class(id, 0, 1);

    s.env.as_contract(&s.contract.address, || {
        let storage = s.env.storage();
        assert!(storage.instance().get_ttl() >= 120 * DAY);
        for key in [Key::Term(id), Key::Roster(id), Key::Progress(id)] {
            assert!(storage.persistent().get_ttl(&key) >= 120 * DAY);
        }
    });
}
