use soroban_sdk::{contractevent, Address};

#[contractevent]
pub struct TermCreated {
    #[topic]
    pub term: u32,
    #[topic]
    pub teacher: Address,
}

#[contractevent]
pub struct Joined {
    #[topic]
    pub term: u32,
    pub family: u32,
}

#[contractevent]
pub struct ClassOpened {
    #[topic]
    pub term: u32,
    pub week: u32,
}

#[contractevent]
pub struct CheckedIn {
    #[topic]
    pub term: u32,
    pub family: u32,
    pub week: u32,
    /// True once enough students are in for the teacher to be paid for this week.
    pub week_passed: bool,
}

#[contractevent]
pub struct WeeksPaid {
    #[topic]
    pub term: u32,
    pub weeks: u32,
    pub amount: i128,
}

/// The unearned fees went back. The token's own transfer events list each family's share.
#[contractevent]
pub struct Dismissed {
    #[topic]
    pub term: u32,
    pub refunded: i128,
    /// Families whose refund could not be delivered, one bit each.
    pub owed: u64,
}

#[contractevent]
pub struct Claimed {
    #[topic]
    pub term: u32,
    pub family: u32,
    pub amount: i128,
}
