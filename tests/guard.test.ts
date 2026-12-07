/**
 * Guard tests — no wallet, no network, no money.
 * Every refusal path must throw PaymentGuardError; the happy path must pass.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  PaymentGuardError,
  atomicUsdcToUsd,
  validatePaymentRequirements,
} from "../src/guard.js";
import {
  BIQ_BASE_URL,
  BIQ_FEE_PAYER,
  BIQ_PAY_TO,
  SOLANA_NETWORK,
  USDC_MINT,
} from "../src/constants.js";

const BRIEF_URL = `${BIQ_BASE_URL}/api/x402/v1/brief`;
const EVENT_RISK_URL = `${BIQ_BASE_URL}/api/x402/v1/event-risk`;
const STABLE_URL = `${BIQ_BASE_URL}/api/x402/v1/stablecoins`;

const goodBrief = {
  scheme: "exact",
  network: SOLANA_NETWORK,
  amount: "10000",
  asset: USDC_MINT,
  payTo: BIQ_PAY_TO,
  maxTimeoutSeconds: 300,
  extra: { feePayer: BIQ_FEE_PAYER },
};

test("accepts the exact brief quote", () => {
  const r = validatePaymentRequirements(goodBrief, BRIEF_URL);
  assert.equal(r.id, "brief");
});

test("accepts event-risk and stablecoins at their own caps", () => {
  assert.equal(
    validatePaymentRequirements({ ...goodBrief, amount: "50000" }, EVENT_RISK_URL).id,
    "event-risk",
  );
  assert.equal(
    validatePaymentRequirements({ ...goodBrief, amount: "20000" }, STABLE_URL).id,
    "stablecoins",
  );
});

test("refuses an unknown resource URL", () => {
  assert.throws(
    () => validatePaymentRequirements(goodBrief, "https://www.blockchainiq.co/api/x402/v1/cardano"),
    PaymentGuardError,
  );
  assert.throws(
    () => validatePaymentRequirements(goodBrief, "https://evil.example/brief"),
    PaymentGuardError,
  );
});

test("refuses wrong network / scheme / asset / recipient", () => {
  assert.throws(
    () => validatePaymentRequirements({ ...goodBrief, network: "eip155:8453" }, BRIEF_URL),
    /wrong network/,
  );
  assert.throws(
    () => validatePaymentRequirements({ ...goodBrief, scheme: "upto" }, BRIEF_URL),
    /wrong scheme/,
  );
  assert.throws(
    () => validatePaymentRequirements({ ...goodBrief, asset: "So11111111111111111111111111111111111111112" }, BRIEF_URL),
    /wrong asset/,
  );
  assert.throws(
    () => validatePaymentRequirements({ ...goodBrief, payTo: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }, BRIEF_URL),
    /wrong recipient/,
  );
});

test("refuses amounts above the cap, zero, negative, or malformed", () => {
  for (const amount of ["10001", "1000000", "0", "-1", "0.01", "abc", ""]) {
    assert.throws(
      () => validatePaymentRequirements({ ...goodBrief, amount }, BRIEF_URL),
      PaymentGuardError,
      `amount ${JSON.stringify(amount)} should be refused`,
    );
  }
  // Same $0.01 quote must NOT pay for the $0.05 resource's cap and vice versa:
  // an event-risk quote of 10000 is fine (under its cap), a brief quote of 50000 is not.
  assert.throws(
    () => validatePaymentRequirements({ ...goodBrief, amount: "50000" }, BRIEF_URL),
    /exceeds cap/,
  );
});

test("refuses long validity windows and split payees", () => {
  assert.throws(
    () => validatePaymentRequirements({ ...goodBrief, maxTimeoutSeconds: 301 }, BRIEF_URL),
    /maxTimeoutSeconds/,
  );
  assert.throws(
    () =>
      validatePaymentRequirements(
        { ...goodBrief, extra: { splits: [{ payTo: BIQ_PAY_TO, amount: "100" }] } },
        BRIEF_URL,
      ),
    /split payees/,
  );
  assert.throws(
    () =>
      validatePaymentRequirements(
        { ...goodBrief, extra: { feePayer: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" } },
        BRIEF_URL,
      ),
    /feePayer/,
  );
});

test("accepts quotes without optional fields (no timeout, no extra)", () => {
  const { maxTimeoutSeconds: _t, extra: _e, ...minimal } = goodBrief;
  assert.equal(validatePaymentRequirements(minimal, BRIEF_URL).id, "brief");
});

test("atomicUsdcToUsd formats correctly", () => {
  assert.equal(atomicUsdcToUsd("10000"), "$0.01");
  assert.equal(atomicUsdcToUsd("50000"), "$0.05");
  assert.equal(atomicUsdcToUsd("20000"), "$0.02");
  assert.equal(atomicUsdcToUsd("1000000"), "$1.00");
});
