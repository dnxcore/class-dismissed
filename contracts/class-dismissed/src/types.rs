use soroban_sdk::{contracterror, contracttype, Address, String, Vec};

/// What a term promises. Fixed when the teacher creates it and never changed.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Term {
    /// Who opens classes and gets paid.
    pub teacher: Address,
    /// The token fees are paid in.
    pub token: Address,
    pub name: String,
    /// One family's fee for the whole term. Divides evenly by `weeks`.
    pub fee: i128,
    /// Weeks the fee pays for.
    pub weeks: u32,
    /// Extra weeks after those, in which a teacher can make up a class that was held back or
    /// missed. A make-up class earns one of the weeks still unpaid, never an extra one.
    pub makeup_weeks: u32,
    /// How long a week lasts. 604,800 is a real week; the demo uses 60.
    pub week_seconds: u64,
    /// When week 1 begins. Families join before this.
    pub start: u64,
    /// The share of paid students, in percent, that has to check in for a week to be paid.
    pub quorum_percent: u32,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Family {
    /// Paid the fee, and gets the refund.
    pub parent: Address,
    /// Signs the weekly check-in. Never pays anything.
    pub student: Address,
}

/// What has happened so far. In every bit mask, bit `w` stands for week `w`, counted from 0.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Progress {
    /// Weeks in which the teacher opened a class.
    pub opened: u64,
    /// Weeks in which enough students checked in. Each one has earned the teacher a week's fee.
    pub passed: u64,
    /// One mask per family, in roster order: the weeks its student checked in.
    pub attendance: Vec<u64>,
    /// How many of the earned weeks have already been paid out to the teacher.
    pub released_weeks: u32,
    /// True once the unearned fees have been sent back. Nothing else happens after that.
    pub dismissed: bool,
    /// Bit `f` is set if family `f`'s refund could not be delivered and is waiting to be claimed.
    pub owed: u64,
}

/// Everything a page needs about a term, in one read.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct View {
    pub term: Term,
    pub families: Vec<Family>,
    pub progress: Progress,
    /// Students that have to check in for a week to be paid, given today's roster.
    pub needed: u32,
    /// From this moment anyone can send the unearned fees back, unless a class is opened first.
    pub refund_at: u64,
    /// The ledger's clock when this was read.
    pub now: u64,
}

// Numbered from 101 so that they never collide with the codes of Stellar's own token contract.
#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// There is no term with that number.
    TermNotFound = 101,
    /// The term's figures don't add up.
    BadTerm = 102,
    /// Families join before the first week begins.
    EnrolmentClosed = 103,
    /// The term is full.
    TermFull = 104,
    /// Each family needs its own student key.
    StudentTaken = 105,
    /// The first week has not begun.
    NotStarted = 106,
    /// The term is over.
    TermOver = 107,
    /// Two weeks went by with no class. The teacher cannot reopen the term.
    TermLapsed = 108,
    /// This week's class is already open.
    AlreadyOpened = 109,
    /// Every week the fees pay for has been earned.
    AllWeeksEarned = 110,
    /// The teacher has not opened a class this week.
    ClassNotOpen = 111,
    /// This student already checked in this week.
    AlreadyCheckedIn = 112,
    /// There is no family with that number.
    FamilyNotFound = 113,
    /// There is nothing to pay.
    NothingToPay = 114,
    /// The term has neither lapsed nor ended.
    TooEarly = 115,
    /// The unearned fees have already been sent back.
    Dismissed = 116,
    /// The teacher's account cannot hold the token, so it could never be paid.
    TeacherCannotBePaid = 117,
}
