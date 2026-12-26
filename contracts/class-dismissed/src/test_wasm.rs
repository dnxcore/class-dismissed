//! The same story told to the built .wasm, the bytes that are actually deployed, with mainnet's
//! per-transaction limits enforced by the test host. Run `stellar contract build` first, then
//! `cargo test --features wasm-tests`.

extern crate std;

use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Address, Env, String,
};

use crate::MAX_FAMILIES;

mod built {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/class_dismissed.wasm");
}

const START: u64 = 1_800_000_000;
const WEEK: u64 = 604_800;
const WEEKLY: i128 = 100_000_000;

#[test]
fn the_largest_term_is_refunded_in_one_transaction() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START - 100);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let cash = TokenClient::new(&env, &asset.address());
    let id = env.register(built::WASM, ());
    let contract = built::Client::new(&env, &id);
    let teacher = Address::generate(&env);
    let term = contract.create_term(&built::Term {
        teacher: teacher.clone(),
        token: asset.address(),
        name: String::from_str(&env, "Evening physics batch"),
        fee: 8 * WEEKLY,
        weeks: 8,
        makeup_weeks: 2,
        week_seconds: WEEK,
        start: START,
        quorum_percent: 60,
    });

    let parents: std::vec::Vec<Address> = (0..MAX_FAMILIES)
        .map(|_| {
            let parent = Address::generate(&env);
            StellarAssetClient::new(&env, &asset.address()).mint(&parent, &(8 * WEEKLY));
            contract.join(&term, &parent, &Address::generate(&env));
            parent
        })
        .collect();

    for week in 0..6 {
        env.ledger().set_timestamp(START + week * WEEK);
        // The test host also meters its own bookkeeping and would run out of it with 40 families.
        // The network's per-transaction resource limits are still checked after every call.
        env.cost_estimate().budget().reset_unlimited();
        contract.open_class(&term);
        for family in 0..24 {
            contract.check_in(&term, &family);
        }
        contract.release(&term);
    }
    env.ledger().set_timestamp(START + 8 * WEEK);
    // The refund needs no signature from anyone. Switching the mocked signatures off proves that.
    env.set_auths(&[]);
    env.cost_estimate().budget().reset_unlimited();
    let refunded = contract.dismiss(&term);

    let cost = env.cost_estimate().resources();
    std::println!(
        "refund of {MAX_FAMILIES} families: {} instructions, {} entries written, {} event bytes",
        cost.instructions,
        cost.write_entries,
        cost.contract_events_size_bytes,
    );
    assert!(cost.write_entries <= 200);
    assert!(cost.contract_events_size_bytes <= 16_384);
    assert_eq!(refunded, i128::from(MAX_FAMILIES) * 2 * WEEKLY);
    for parent in &parents {
        assert_eq!(cash.balance(parent), 2 * WEEKLY);
    }
    assert_eq!(
        cash.balance(&teacher),
        i128::from(MAX_FAMILIES) * 6 * WEEKLY
    );
    assert_eq!(cash.balance(&id), 0);
}
