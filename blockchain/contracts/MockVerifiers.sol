// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title MockVerifierTrue
 * @notice Test amaçlı Groth16 verifier mock'u — her zaman true döner.
 *         ZKVoting.test.js'de geçerli proof senaryolarını test etmek için kullanılır.
 */
contract MockVerifierTrue {
    function verifyProof(
        uint[2] calldata,
        uint[2][2] calldata,
        uint[2] calldata,
        uint[3] calldata
    ) external pure returns (bool) {
        return true;
    }
}

/**
 * @title MockVerifierFalse
 * @notice Test amaçlı Groth16 verifier mock'u — her zaman false döner.
 *         ZKVoting.test.js'de geçersiz proof senaryolarını test etmek için kullanılır.
 */
contract MockVerifierFalse {
    function verifyProof(
        uint[2] calldata,
        uint[2][2] calldata,
        uint[2] calldata,
        uint[3] calldata
    ) external pure returns (bool) {
        return false;
    }
}
