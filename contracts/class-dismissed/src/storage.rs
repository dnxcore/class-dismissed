use soroban_sdk::{contracttype, Env, IntoVal, TryFromVal, Val, Vec};

use crate::types::{Error, Family, Progress, Term};

#[contracttype]
pub enum Key {
    /// How many terms were ever created.
    Count,
    Term(u32),
    Roster(u32),
    Progress(u32),
}

// Storage on Stellar is rented. Every write tops the rent up to 130 days once less than 125 are
// left, so a term's entries always outlive the last thing that happened to it by four months. An
// entry that does outlive its rent is archived, not deleted, and is restored by the next
// transaction that uses it.
pub const DAY: u32 = 24 * 60 * 60 / 5; // ledgers, at 5 seconds each
pub const TOP_UP_BELOW: u32 = 125 * DAY;
pub const TOP_UP_TO: u32 = 130 * DAY;

pub fn count(env: &Env) -> u32 {
    env.storage().instance().get(&Key::Count).unwrap_or(0)
}

/// Stores a new term and returns its number.
pub fn add_term(env: &Env, term: &Term) -> u32 {
    let id = count(env);
    env.storage().instance().set(&Key::Count, &(id + 1));
    save(env, &Key::Term(id), term);
    save(env, &Key::Roster(id), &Vec::<Family>::new(env));
    save(
        env,
        &Key::Progress(id),
        &Progress {
            opened: 0,
            passed: 0,
            attendance: Vec::new(env),
            released_weeks: 0,
            dismissed: false,
            owed: 0,
        },
    );
    id
}

pub fn term(env: &Env, id: u32) -> Result<Term, Error> {
    load(env, &Key::Term(id))
}

pub fn roster(env: &Env, id: u32) -> Result<Vec<Family>, Error> {
    load(env, &Key::Roster(id))
}

pub fn set_roster(env: &Env, id: u32, roster: &Vec<Family>) {
    save(env, &Key::Roster(id), roster);
}

pub fn progress(env: &Env, id: u32) -> Result<Progress, Error> {
    load(env, &Key::Progress(id))
}

/// Saves what happened and keeps the whole term, not just this entry, paid up.
pub fn set_progress(env: &Env, id: u32, progress: &Progress) {
    save(env, &Key::Progress(id), progress);
    keep_alive(env, &Key::Term(id));
    keep_alive(env, &Key::Roster(id));
}

fn load<V: TryFromVal<Env, Val>>(env: &Env, key: &Key) -> Result<V, Error> {
    env.storage()
        .persistent()
        .get(key)
        .ok_or(Error::TermNotFound)
}

fn save<V: IntoVal<Env, Val>>(env: &Env, key: &Key, value: &V) {
    env.storage().persistent().set(key, value);
    keep_alive(env, key);
}

fn keep_alive(env: &Env, key: &Key) {
    env.storage()
        .persistent()
        .extend_ttl(key, TOP_UP_BELOW, TOP_UP_TO);
    env.storage().instance().extend_ttl(TOP_UP_BELOW, TOP_UP_TO);
}
