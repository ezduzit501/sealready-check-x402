import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RULES_VERSION,
  SUPPORTED_STATES,
  DISCLAIMER,
  describeInputs,
  checkEligibility,
} from "../lib/eligibility.js";

const EXPECTED_DISCLAIMER =
  "Informational screening only. Not legal advice. Not a government or court service. SealReady is not affiliated with any court or agency. Confirm with an attorney or the court before filing.";
const PRIMARY_HOSTS = ["arkleg.state.ar.us", "media.ark.org", "txcourts.gov", "statutes.capitol.texas.gov", "azleg.gov", "azcourts.gov"];

const base = { completed: "yes", pending: "no", category: "none" };
const run = (o) => checkEligibility({ ...base, ...o });

function assertWellFormed(r) {
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.rulesVersion, RULES_VERSION);
  assert.ok(["likely_eligible", "possibly_eligible", "likely_not_eligible", "needs_review"].includes(r.verdict));
  assert.equal(typeof r.remedy, "string");
  assert.ok(r.waitingPeriod && "requiredYears" in r.waitingPeriod && "metYears" in r.waitingPeriod && "met" in r.waitingPeriod);
  assert.ok(Array.isArray(r.reasons) && r.reasons.length > 0);
  assert.ok(Array.isArray(r.blockers));
  assert.ok(Array.isArray(r.nextSteps) && r.nextSteps.length > 0);
  assert.ok(Array.isArray(r.citations) && r.citations.length > 0);
  for (const c of r.citations) {
    assert.equal(typeof c.label, "string");
    const host = new URL(c.url).hostname.replace(/^www\./, "");
    assert.ok(PRIMARY_HOSTS.includes(host), `non-primary citation host ${host}`);
    assert.ok(c.url.startsWith("https://"));
  }
  assert.equal(r.disclaimer, EXPECTED_DISCLAIMER);
}

test("exports and constants", () => {
  assert.equal(RULES_VERSION, "2026-12-29");
  assert.deepEqual(SUPPORTED_STATES, ["AR", "TX", "AZ"]);
  assert.equal(DISCLAIMER, EXPECTED_DISCLAIMER);
  const d = describeInputs();
  for (const k of ["state", "level", "outcome", "years", "completed", "pending", "category", "felony_class"]) {
    assert.ok(d.fields[k], `missing field ${k}`);
  }
  assert.deepEqual(d.fields.state.enum, ["AR", "TX", "AZ"]);
  for (const ex of d.examples) assertWellFormed(checkEligibility(ex));
});

// ---------------- bad input ----------------
test("bad input never throws and names the field", () => {
  const cases = [
    [undefined, "input"],
    [null, "input"],
    ["AR", "input"],
    [{}, "state"],
    [{ ...base, state: "CA", level: "felony", outcome: "convicted", years: 3 }, "state"],
    [{ ...base, state: "AR", outcome: "convicted", years: 3 }, "level"],
    [{ ...base, state: "AR", level: "capital", outcome: "convicted", years: 3 }, "level"],
    [{ ...base, state: "AR", level: "felony", years: 3 }, "outcome"],
    [{ ...base, state: "AR", level: "felony", outcome: "pardoned", years: 3 }, "outcome"],
    [{ ...base, state: "AR", level: "felony", outcome: "convicted" }, "years"],
    [{ ...base, state: "AR", level: "felony", outcome: "convicted", years: "abc" }, "years"],
    [{ ...base, state: "AR", level: "felony", outcome: "convicted", years: "-1" }, "years"],
    [{ ...base, state: "AR", level: "felony", outcome: "convicted", years: "500" }, "years"],
    [{ ...base, state: "AR", level: "felony", outcome: "convicted", years: 3, completed: "maybe" }, "completed"],
    [{ ...base, state: "AR", level: "felony", outcome: "convicted", years: 3, pending: "sometimes" }, "pending"],
    [{ ...base, state: "AR", level: "felony", outcome: "convicted", years: 3, category: "arson" }, "category"],
  ];
  for (const [input, field] of cases) {
    let r;
    assert.doesNotThrow(() => { r = checkEligibility(input); });
    assert.equal(r.ok, false, JSON.stringify(input));
    assert.equal(r.field, field, JSON.stringify(input));
    assert.equal(typeof r.error, "string");
  }
});

test("coerces strings, case and aliases", () => {
  const r = checkEligibility({ state: " ar ", level: "Misdemeanor", outcome: "Convicted", years: "4.9", completed: "YES", pending: "No", category: "" });
  assertWellFormed(r);
  assert.equal(r.state, "AR");
  assert.equal(r.waitingPeriod.metYears, 4);
  const r2 = checkEligibility({ state: "tx", level: "misd", outcome: "not guilty", years: 0, completed: "y", pending: "n", category: "DUI" });
  assertWellFormed(r2);
  assert.equal(r2.remedy.includes("expunction"), true);
  const r3 = checkEligibility({ state: "AZ", level: "felony", outcome: "nolle prosequi", years: ["2"], completed: true, pending: false });
  assertWellFormed(r3);
  assert.equal(r3.verdict, "likely_eligible");
});

// ---------------- cross-cutting guards ----------------
test("pending charges block every state and outcome", () => {
  for (const state of SUPPORTED_STATES) {
    for (const outcome of ["convicted", "dismissed", "acquitted", "deferred", "not_charged"]) {
      const r = run({ state, level: "misdemeanor", outcome, years: 20, pending: "yes" });
      assertWellFormed(r);
      assert.equal(r.verdict, "likely_not_eligible", `${state} ${outcome}`);
      assert.ok(r.blockers.some((b) => /pending/i.test(b)));
    }
  }
});

test("unfinished sentence blocks conviction and deferred paths", () => {
  for (const state of SUPPORTED_STATES) {
    for (const outcome of ["convicted", "deferred"]) {
      const r = run({ state, level: "misdemeanor", outcome, years: 20, completed: "no" });
      assert.equal(r.verdict, "likely_not_eligible", `${state} ${outcome}`);
      assert.ok(r.blockers.some((b) => /not finished/i.test(b)));
    }
  }
  // dismissal does not depend on a sentence
  assert.equal(run({ state: "AZ", level: "felony", outcome: "dismissed", years: 0, completed: "no" }).verdict, "likely_eligible");
});

test("unknown completion caps conviction verdicts at needs_review", () => {
  const r = checkEligibility({ state: "AR", level: "misdemeanor", outcome: "convicted", years: 3 });
  assertWellFormed(r);
  assert.equal(r.verdict, "needs_review");
  assert.ok(r.reasons.some((x) => /assumed none/.test(x)));
});

// ---------------- Arkansas ----------------
test("AR: ordinary misdemeanor conviction is likely eligible", () => {
  const r = run({ state: "AR", level: "misdemeanor", outcome: "convicted", years: 1 });
  assertWellFormed(r);
  assert.equal(r.verdict, "likely_eligible");
  assert.equal(r.waitingPeriod.requiredYears, 0);
  assert.match(r.remedy, /Comprehensive Criminal Record Sealing Act of 2013/);
});

test("AR: listed misdemeanors (DWI, domestic battering) need 5 years", () => {
  const early = run({ state: "AR", level: "misdemeanor", outcome: "convicted", years: 3, category: "dwi" });
  assert.equal(early.verdict, "likely_not_eligible");
  assert.equal(early.waitingPeriod.requiredYears, 5);
  assert.equal(early.waitingPeriod.met, false);
  const later = run({ state: "AR", level: "misdemeanor", outcome: "convicted", years: 5, category: "family_violence" });
  assert.equal(later.verdict, "possibly_eligible");
  assert.equal(later.waitingPeriod.met, true);
});

test("AR: felony class rules", () => {
  assert.equal(run({ state: "AR", level: "felony", outcome: "convicted", years: 10, felony_class: "Class Y" }).verdict, "likely_not_eligible");
  assert.equal(run({ state: "AR", level: "felony", outcome: "convicted", years: 10, felony_class: "Class B" }).verdict, "needs_review");
  assert.equal(run({ state: "AR", level: "felony", outcome: "convicted", years: 6, felony_class: "Class D" }).verdict, "possibly_eligible");
  assert.equal(run({ state: "AR", level: "felony", outcome: "convicted", years: 1, felony_class: "Class C" }).verdict, "needs_review");
  assert.equal(run({ state: "AR", level: "felony", outcome: "convicted", years: 10 }).verdict, "needs_review");
  assert.equal(run({ state: "AR", level: "felony", outcome: "convicted", years: 10, felony_class: "D", category: "sex" }).verdict, "likely_not_eligible");
  assert.equal(run({ state: "AR", level: "felony", outcome: "convicted", years: 2, felony_class: "D", category: "violent" }).verdict, "likely_not_eligible");
  // never likely_eligible for any felony conviction
  for (const c of ["Y", "A", "B", "C", "D", "unclassified"]) {
    for (const years of [0, 5, 20]) {
      assert.notEqual(run({ state: "AR", level: "felony", outcome: "convicted", years, felony_class: c }).verdict, "likely_eligible");
    }
  }
});

test("AR: dismissed, acquitted, not charged, deferred", () => {
  assert.equal(run({ state: "AR", level: "felony", outcome: "acquitted", years: 0 }).verdict, "likely_eligible");
  assert.equal(run({ state: "AR", level: "felony", outcome: "dismissed", years: 0 }).verdict, "possibly_eligible");
  assert.equal(run({ state: "AR", level: "felony", outcome: "dismissed", years: 2 }).verdict, "likely_eligible");
  assert.equal(run({ state: "AR", level: "felony", outcome: "not_charged", years: 0 }).verdict, "likely_not_eligible");
  assert.equal(run({ state: "AR", level: "felony", outcome: "not_charged", years: 1 }).verdict, "likely_eligible");
  assert.equal(run({ state: "AR", level: "felony", outcome: "deferred", years: 3 }).verdict, "needs_review");
});

// ---------------- Texas ----------------
test("TX: felony deferred adjudication needs 5 years", () => {
  const early = run({ state: "TX", level: "felony", outcome: "deferred", years: 4 });
  assertWellFormed(early);
  assert.equal(early.verdict, "likely_not_eligible");
  assert.equal(early.waitingPeriod.requiredYears, 5);
  const later = run({ state: "TX", level: "felony", outcome: "deferred", years: 5 });
  assert.equal(later.verdict, "possibly_eligible");
  assert.match(later.remedy, /nondisclosure/);
});

test("TX: misdemeanor deferred", () => {
  assert.equal(run({ state: "TX", level: "misdemeanor", outcome: "deferred", years: 0 }).verdict, "possibly_eligible");
  assert.equal(run({ state: "TX", level: "misdemeanor", outcome: "deferred", years: 2 }).verdict, "likely_eligible");
  assert.equal(run({ state: "TX", level: "misdemeanor", outcome: "deferred", years: 3, category: "dwi" }).verdict, "needs_review");
});

test("TX: 411.074 exclusions bar nondisclosure", () => {
  for (const category of ["sex", "family_violence", "other_excluded"]) {
    const r = run({ state: "TX", level: "misdemeanor", outcome: "deferred", years: 10, category });
    assertWellFormed(r);
    assert.equal(r.verdict, "likely_not_eligible", category);
    assert.ok(r.blockers.length > 0);
  }
});

test("TX: convictions", () => {
  assert.equal(run({ state: "TX", level: "felony", outcome: "convicted", years: 20 }).verdict, "likely_not_eligible");
  assert.equal(run({ state: "TX", level: "misdemeanor", outcome: "convicted", years: 2 }).verdict, "possibly_eligible");
  assert.equal(run({ state: "TX", level: "violation", outcome: "convicted", years: 0 }).verdict, "possibly_eligible");
  assert.equal(run({ state: "TX", level: "misdemeanor", outcome: "convicted", years: 1, category: "dwi" }).verdict, "likely_not_eligible");
  assert.equal(run({ state: "TX", level: "misdemeanor", outcome: "convicted", years: 5, category: "dwi" }).verdict, "possibly_eligible");
});

test("TX: expunction paths are conservative", () => {
  const acq = run({ state: "TX", level: "felony", outcome: "acquitted", years: 0 });
  assertWellFormed(acq);
  assert.equal(acq.verdict, "possibly_eligible");
  assert.match(acq.remedy, /55A/);
  const nc = run({ state: "TX", level: "misdemeanor", outcome: "not_charged", years: 2 });
  assert.equal(nc.verdict, "needs_review");
  assert.equal(nc.waitingPeriod.requiredYears, 1);
  assert.equal(run({ state: "TX", level: "violation", outcome: "not_charged", years: 0 }).waitingPeriod.requiredYears, 0.5);
  assert.equal(run({ state: "TX", level: "felony", outcome: "not_charged", years: 5 }).waitingPeriod.requiredYears, 3);
  assert.equal(run({ state: "TX", level: "felony", outcome: "dismissed", years: 5 }).verdict, "needs_review");
  assert.ok(nc.reasons.some((x) => /attorney review/.test(x)));
});

// ---------------- Arizona ----------------
test("AZ: waiting periods by class (13-911(E))", () => {
  const table = [
    ["felony", "class 2", 10],
    ["felony", "class 3", 10],
    ["felony", "class 4", 5],
    ["felony", "Class 6", 5],
    ["misdemeanor", "class 1", 3],
    ["misdemeanor", "class 2", 2],
    ["misdemeanor", "class 3", 2],
    ["misdemeanor", "", 3],
    ["violation", "", 0],
  ];
  for (const [level, felony_class, req] of table) {
    const before = run({ state: "AZ", level, outcome: "convicted", years: Math.max(req - 1, 0), felony_class });
    const at = run({ state: "AZ", level, outcome: "convicted", years: req, felony_class });
    assertWellFormed(at);
    assert.equal(at.waitingPeriod.requiredYears, req, `${level} ${felony_class}`);
    assert.equal(at.verdict, "possibly_eligible", `${level} ${felony_class}`);
    if (req > 0) assert.equal(before.verdict, "likely_not_eligible", `${level} ${felony_class}`);
    assert.ok(at.reasons.some((x) => /13-905/.test(x)));
  }
});

test("AZ: exclusions and class 1 felony", () => {
  assert.equal(run({ state: "AZ", level: "felony", outcome: "convicted", years: 30, felony_class: "class 1" }).verdict, "likely_not_eligible");
  assert.equal(run({ state: "AZ", level: "felony", outcome: "convicted", years: 30, felony_class: "class 4", category: "violent" }).verdict, "likely_not_eligible");
  assert.equal(run({ state: "AZ", level: "felony", outcome: "convicted", years: 30, felony_class: "class 3", category: "sex" }).verdict, "likely_not_eligible");
  // unknown felony class between 5 and 10 years
  assert.equal(run({ state: "AZ", level: "felony", outcome: "convicted", years: 7 }).verdict, "needs_review");
  assert.equal(run({ state: "AZ", level: "felony", outcome: "convicted", years: 3 }).verdict, "likely_not_eligible");
});

test("AZ: non-conviction outcomes", () => {
  for (const outcome of ["dismissed", "acquitted", "not_charged"]) {
    const r = run({ state: "AZ", level: "felony", outcome, years: 0 });
    assertWellFormed(r);
    assert.equal(r.verdict, "likely_eligible", outcome);
  }
  assert.equal(run({ state: "AZ", level: "felony", outcome: "deferred", years: 3 }).verdict, "needs_review");
});

test("every combination returns a well-formed result", () => {
  let n = 0;
  for (const state of SUPPORTED_STATES)
    for (const level of ["misdemeanor", "felony", "violation"])
      for (const outcome of ["convicted", "dismissed", "acquitted", "deferred", "not_charged"])
        for (const category of ["none", "violent", "sex", "dwi", "family_violence", "other_excluded"])
          for (const years of [0, 1, 3, 5, 12])
            for (const completed of ["yes", "no", undefined]) {
              const r = checkEligibility({ state, level, outcome, years, completed, pending: "no", category, felony_class: "class 4" });
              assertWellFormed(r);
              n++;
            }
  assert.ok(n > 1000);
});
