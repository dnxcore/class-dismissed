use soroban_sdk::{
    testutils::Address as _,
    token::{StellarAssetClient, TokenClient},
    Address, Env,
};

use crate::{FaucetMock, FaucetMockClient, AMOUNT};

#[test]
fn a_drip_hands_out_test_dollars() {
    let env = Env::default();
    env.mock_all_auths();
    let token = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let faucet = env.register(FaucetMock, (token.address(),));
    StellarAssetClient::new(&env, &token.address()).set_admin(&faucet);
    let parent = Address::generate(&env);

    let client = FaucetMockClient::new(&env, &faucet);
    client.drip(&parent);
    client.drip(&parent);

    let balance = TokenClient::new(&env, &token.address()).balance(&parent);
    assert_eq!(balance, 2 * AMOUNT);
    assert_eq!(client.token(), token.address());
}
