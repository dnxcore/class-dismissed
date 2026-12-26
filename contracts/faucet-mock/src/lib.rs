#![no_std]
//! MOCK. Hands out the made-up dollar the demo runs on. It is worth nothing. It is a classic
//! Stellar asset, the same kind of token a real stablecoin such as USDC is, so the term contract
//! would work unchanged with a real one. This contract is the asset's admin, so nobody needs a
//! secret key to get some.

use soroban_sdk::{contract, contractimpl, contracttype, token::StellarAssetClient, Address, Env};

/// What one call hands out: 1,000 test dollars, with 7 decimals.
pub const AMOUNT: i128 = 1_000 * 10_000_000;

#[contracttype]
enum Key {
    Token,
}

#[contract]
pub struct FaucetMock;

#[contractimpl]
impl FaucetMock {
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&Key::Token, &token);
    }

    /// Gives `to` 1,000 test dollars, adding the trustline a new account needs to hold them.
    pub fn drip(env: Env, to: Address) {
        to.require_auth();
        let token: Address = env.storage().instance().get(&Key::Token).unwrap();
        let token = StellarAssetClient::new(&env, &token);
        token.trust(&to);
        token.mint(&to, &AMOUNT);
        env.storage()
            .instance()
            .extend_ttl(125 * 17_280, 130 * 17_280);
    }

    pub fn token(env: Env) -> Address {
        env.storage().instance().get(&Key::Token).unwrap()
    }
}

#[cfg(test)]
mod test;
