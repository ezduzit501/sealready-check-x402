/*
 * SealReady eligibility screener (Arkansas, Texas, Arizona).
 *
 * Rules distilled from primary sources on 2026-12-29. Simplified screener;
 * real eligibility depends on facts a court decides.
 *
 * Design rules for this file:
 *  - Pure ESM, zero dependencies, never throws.
 *  - Never overstate eligibility. Where a rule could not be confirmed from a
 *    primary source on 2026-12-29, the path returns "needs_review" (or at most
 *    "possibly_eligible") and says so in reasons.
 *  - "likely_eligible" is reserved for paths whose rule was read directly in a
 *    primary source and has no waiting period or discretionary bar we cannot see.
 */

export const RULES_VERSION = "2026-12-29";
export const SUPPORTED_STATES = ["AR", "TX", "AZ"];

export const DISCLAIMER =
  "Informational screening only. Not legal advice. Not a government or court service. SealReady is not affiliated with any court or agency. Confirm with an attorney or the court before filing.";

const LEVELS = ["misdemeanor", "felony", "violation"];
const OUTCOMES = ["convicted", "dismissed", "acquitted", "deferred", "not_charged"];
const CATEGORIES = ["none", "violent", "sex", "dwi", "family_violence", "other_excluded"];

const ATTORNEY = "This part of the rule needs attorney review: it could not be fully confirmed from a primary source on 2026-12-29.";

// ---------------------------------------------------------------------------
// Citations (primary sources only: legislature, court, or state agency pages)
// ---------------------------------------------------------------------------
const CITES = {
  AR_ACT1460: {
    label: "Ark. Act 1460 of 2013, Comprehensive Criminal Record Sealing Act (Ark. Code Ann. 16-90-1401 et seq.)",
    url: "https://www.arkleg.state.ar.us/Acts/FTPDocument?path=%2FACTS%2F2013R%2FPublic%2F&file=1460.pdf&ddBienniumSession=2013%2F2013R",
  },
  AR_ACT680: {
    label: "Ark. Act 680 of 2019 (amends 16-90-1405, 16-90-1406)",
    url: "https://arkleg.state.ar.us/Home/FTPDocument?path=%2FACTS%2F2019R%2FPublic%2FACT680.pdf",
  },
  AR_ACT341: {
    label: "Ark. Act 341 of 2021 (amends 16-90-1406, 16-90-1408, 16-90-1413)",
    url: "https://www.arkleg.state.ar.us/Home/FTPDocument?path=%2FACTS%2F2021R%2FPublic%2FACT341.pdf",
  },
  AR_ACIC_MISD: {
    label: "Arkansas Crime Information Center uniform misdemeanor sealing petition (rev. 10/25/2023)",
    url: "https://media.ark.org/dps/3-Misdemeanor-Petition-8_01_2023.pdf",
  },
  TX_OCA_ND: {
    label: "Texas Office of Court Administration, Overview of Orders of Nondisclosure (rev. Aug. 2026), Gov't Code ch. 411 subch. E-1",
    url: "https://www.txcourts.gov/media/1438062/overview-of-orders-of-nondisclosure.pdf",
  },
  TX_GOV411: {
    label: "Tex. Gov't Code ch. 411 (subch. E-1, 411.071 to 411.0775)",
    url: "https://statutes.capitol.texas.gov/Docs/GV/htm/GV.411.htm",
  },
  TX_CCP55A: {
    label: "Tex. Code Crim. Proc. ch. 55A, Expunction of Criminal Records",
    url: "https://statutes.capitol.texas.gov/Docs/CR/htm/CR.55A.htm",
  },
  AZ_911: {
    label: "A.R.S. 13-911, Sealing of arrest, conviction and sentencing records",
    url: "https://www.azleg.gov/ars/13/00911.htm",
  },
  AZ_905: {
    label: "A.R.S. 13-905, Setting aside judgment",
    url: "https://www.azleg.gov/ars/13/00905.htm",
  },
  AZ_COURTS: {
    label: "Arizona Judicial Branch self-service center: Sealing records",
    url: "https://azcourts.gov/selfservicecenter/Criminal-Law/Sealing-records",
  },
};

// ---------------------------------------------------------------------------
// Input description and coercion
// ---------------------------------------------------------------------------
export function describeInputs() {
  return {
    rulesVersion: RULES_VERSION,
    fields: {
      state: { type: "string", required: true, enum: SUPPORTED_STATES, description: "State where the case happened." },
      level: { type: "string", required: true, enum: LEVELS, description: "Offense level. 'violation' = AR violation, TX Class C fine-only, AZ petty offense." },
      outcome: { type: "string", required: true, enum: OUTCOMES, description: "How the case ended. Use 'dismissed' for nolle prosequi." },
      years: { type: "integer", required: true, minimum: 0, maximum: 100, description: "Whole years since sentence, probation or deferred period was fully completed (or since arrest/dismissal)." },
      completed: { type: "string", required: false, enum: ["yes", "no"], description: "Sentence, probation, fines and restitution all done. Unknown is treated cautiously." },
      pending: { type: "string", required: false, enum: ["yes", "no"], default: "no", description: "Any criminal charges pending now." },
      category: { type: "string", required: false, enum: CATEGORIES, default: "none", description: "Offense category, if any." },
      felony_class: { type: "string", required: false, description: "Optional class, e.g. AR 'Class D', TX 'state jail', AZ 'class 6'. For AZ misdemeanors you may pass 'class 1'." },
    },
    examples: [
      { state: "AR", level: "misdemeanor", outcome: "convicted", years: "1", completed: "yes", pending: "no" },
      { state: "TX", level: "felony", outcome: "deferred", years: "6", completed: "yes", pending: "no" },
      { state: "AZ", level: "felony", outcome: "convicted", years: "6", completed: "yes", pending: "no", felony_class: "class 5" },
    ],
  };
}

function bad(error, field) {
  return { ok: false, error, field };
}

function str(v) {
  if (v === undefined || v === null) return "";
  if (Array.isArray(v)) v = v[0];
  return String(v).trim();
}

function norm(v) {
  return str(v).toLowerCase().replace(/[\s-]+/g, "_");
}

function yesNo(v) {
  if (v === true) return true;
  if (v === false) return false;
  const s = norm(v);
  if (s === "") return null;
  if (["yes", "y", "true", "1", "on"].includes(s)) return true;
  if (["no", "n", "false", "0", "off"].includes(s)) return false;
  return undefined; // invalid
}

const OUTCOME_ALIASES = {
  conviction: "convicted", guilty: "convicted", plea: "convicted",
  dismissal: "dismissed", nolle: "dismissed", nolle_prosequi: "dismissed", nolle_prossed: "dismissed",
  acquittal: "acquitted", not_guilty: "acquitted",
  deferred_adjudication: "deferred", diversion: "deferred",
  no_charges: "not_charged", not_filed: "not_charged", arrest_only: "not_charged", uncharged: "not_charged",
};
const LEVEL_ALIASES = { misd: "misdemeanor", misdemeanour: "misdemeanor", petty: "violation", petty_offense: "violation", class_c: "violation", infraction: "violation" };
const CATEGORY_ALIASES = { "": "none", dui: "dwi", owi: "dwi", bwi: "dwi", domestic: "family_violence", dv: "family_violence", domestic_violence: "family_violence", sexual: "sex", sex_offense: "sex", excluded: "other_excluded" };

function normalize(input) {
  if (input === null || typeof input !== "object") return bad("Input must be an object of query fields.", "input");

  const state = str(input.state).toUpperCase();
  if (!state) return bad("state is required.", "state");
  if (!SUPPORTED_STATES.includes(state)) return bad(`state must be one of ${SUPPORTED_STATES.join(", ")}.`, "state");

  let level = norm(input.level);
  level = LEVEL_ALIASES[level] || level;
  if (!level) return bad("level is required.", "level");
  if (!LEVELS.includes(level)) return bad(`level must be one of ${LEVELS.join(", ")}.`, "level");

  let outcome = norm(input.outcome);
  outcome = OUTCOME_ALIASES[outcome] || outcome;
  if (!outcome) return bad("outcome is required.", "outcome");
  if (!OUTCOMES.includes(outcome)) return bad(`outcome must be one of ${OUTCOMES.join(", ")}.`, "outcome");

  const yRaw = str(input.years);
  if (yRaw === "") return bad("years is required.", "years");
  const yNum = Number(yRaw);
  if (!Number.isFinite(yNum)) return bad("years must be a number.", "years");
  if (yNum < 0) return bad("years cannot be negative.", "years");
  if (yNum > 100) return bad("years must be 100 or less.", "years");
  const years = Math.floor(yNum);

  const completed = yesNo(input.completed);
  if (completed === undefined) return bad("completed must be yes or no.", "completed");
  const pendingRaw = yesNo(input.pending);
  if (pendingRaw === undefined) return bad("pending must be yes or no.", "pending");

  let category = norm(input.category);
  category = CATEGORY_ALIASES[category] ?? category;
  if (!CATEGORIES.includes(category)) return bad(`category must be one of ${CATEGORIES.join(", ")}.`, "category");

  const felonyClass = str(input.felony_class ?? input.felonyClass).slice(0, 40);

  return {
    ok: true,
    state, level, outcome, years, category, felonyClass,
    completed,                     // true | false | null (unknown)
    pending: pendingRaw === true,
    pendingUnknown: pendingRaw === null,
  };
}

// ---------------------------------------------------------------------------
// Result helpers
// ---------------------------------------------------------------------------
const RANK = { likely_eligible: 3, possibly_eligible: 2, needs_review: 1, likely_not_eligible: 0 };

function makeResult(f, r) {
  const out = {
    ok: true,
    state: f.state,
    rulesVersion: RULES_VERSION,
    verdict: r.verdict,
    remedy: r.remedy,
    waitingPeriod: {
      requiredYears: r.requiredYears === undefined ? null : r.requiredYears,
      metYears: f.years,
      met: r.requiredYears === null || r.requiredYears === undefined ? null : f.years >= r.requiredYears,
    },
    reasons: [...(r.reasons || [])],
    blockers: [...(r.blockers || [])],
    nextSteps: [...(r.nextSteps || [])],
    citations: r.citations || [],
    disclaimer: DISCLAIMER,
  };
  if (r.met !== undefined) out.waitingPeriod.met = r.met;
  if (out.reasons.length === 0) out.reasons.push(out.blockers.length ? "A blocker below stops this path for now." : "See the citations for the rule that applies.");
  if (f.pendingUnknown) out.reasons.push("You did not say whether any charges are pending. This screen assumed none; a pending charge usually blocks relief.");
  return out;
}

// Apply cross-cutting guards. Pending charges block everything; an
// unfinished sentence blocks conviction/deferred paths; unknown completion caps
// the verdict at needs_review.
function guard(f, r) {
  const sentencePath = f.outcome === "convicted" || f.outcome === "deferred";
  if (f.pending) {
    r.verdict = "likely_not_eligible";
    r.blockers = [...(r.blockers || []), "You have pending criminal charges. Courts generally will not grant sealing, expunction or nondisclosure while a charge is pending."];
  }
  if (sentencePath && f.completed === false) {
    r.verdict = "likely_not_eligible";
    r.blockers = [...(r.blockers || []), "Your sentence, probation, fines or restitution are not finished. The waiting period does not start until everything is done."];
  }
  if (sentencePath && f.completed === null && RANK[r.verdict] > RANK.needs_review) {
    r.verdict = "needs_review";
    r.reasons = [...(r.reasons || []), "You did not say whether your sentence, probation and fines are fully done, so this screen cannot confirm eligibility."];
  }
  return r;
}

const STEPS_COMMON = [
  "Get your official criminal history so you know every case on your record.",
  "Get the court records (judgment, disposition, proof you completed your sentence) for this case.",
];

// ---------------------------------------------------------------------------
// ARKANSAS
// Comprehensive Criminal Record Sealing Act of 2013, Ark. Code Ann. 16-90-1401 et seq.
//   16-90-1405 misdemeanors/violations: petition after completing sentence
//     (Act 680 of 2019 text: 60 days; ACIC 2023 form states no wait);
//     5 years for listed offenses (negligent homicide, 3rd-degree battery,
//     indecent exposure, public sexual indecency, 4th-degree sexual assault,
//     3rd-degree domestic battering, misdemeanor DWI 5-65-103).
//   16-90-1406 felonies: Class C/D, unclassified, certain A/B drug offenses;
//     no more than one prior felony. Act 341 of 2021 text: nonviolent C/D
//     immediately after completion; violent C/D after 5 years.
//   16-90-1408 ineligible: Class Y, A, B (except 1406 drug), manslaughter,
//     felony sex offenses, felonies involving violence under 5-4-501(d)(2),
//     felonies where any time was served in the Division of Correction (Act 341).
//   16-90-1409 arrest, no charges within 1 year; 16-90-1410 nolle prosequi after
//     1 year; dismissal/acquittal (not by mental disease or defect) no wait.
//   16-90-1415(b) felony: clear and convincing evidence; prosecutor may object (1413).
// Verified 2026-12-29 against the Act texts on arkleg.state.ar.us and the ACIC form.
// Not verified: the current codified wording after all amendments (Arkansas Code
// is hosted by a private publisher). Felony paths are capped at possibly_eligible.
// ---------------------------------------------------------------------------
function parseArClass(s) {
  const t = s.toLowerCase().replace(/class|felony|[^a-z]/g, "");
  if (["y", "a", "b", "c", "d"].includes(t)) return t.toUpperCase();
  if (t.startsWith("unclass")) return "unclassified";
  return null;
}

function arkansas(f) {
  const remedy = "Arkansas sealing (Comprehensive Criminal Record Sealing Act of 2013, Ark. Code Ann. 16-90-1401 et seq.)";
  const citations = [CITES.AR_ACT1460, CITES.AR_ACT680, CITES.AR_ACT341, CITES.AR_ACIC_MISD];
  const nextSteps = [...STEPS_COMMON, "Use the uniform sealing petition from the Arkansas Crime Information Center and file it in the court where the case was handled.", "Serve the prosecuting attorney; they may object."];
  const r = { remedy, citations, nextSteps, reasons: [], blockers: [] };

  if (f.outcome === "acquitted") {
    r.verdict = "likely_eligible";
    r.requiredYears = 0;
    r.reasons.push("Arkansas lets you petition to seal an acquittal with no waiting period (16-90-1410).");
    r.reasons.push("An acquittal based on mental disease or defect is not covered.");
    return guard(f, r);
  }
  if (f.outcome === "dismissed") {
    r.requiredYears = 1;
    r.met = f.years >= 1 ? true : null;
    if (f.years >= 1) {
      r.verdict = "likely_eligible";
      r.reasons.push("Arkansas lets you petition to seal a dismissed case (16-90-1410). Over a year has passed, which also covers a nolle prosequi.");
    } else {
      r.verdict = "possibly_eligible";
      r.reasons.push("A dismissal can be sealed with no wait, but a nolle prosequi needs one year after the order (16-90-1410). Check which one your case was.");
    }
    return guard(f, r);
  }
  if (f.outcome === "not_charged") {
    r.requiredYears = 1;
    r.reasons.push("Arkansas lets you seal an arrest record when no charges were filed within one year of the arrest (16-90-1409).");
    if (f.years >= 1) {
      r.verdict = "likely_eligible";
      r.reasons.push("Over a year has passed since the arrest, so you can petition if no charge was filed in that time.");
    } else {
      r.verdict = "likely_not_eligible";
      r.blockers.push("Arkansas requires one year to pass after the arrest with no charges filed before you can petition (16-90-1409).");
    }
    return guard(f, r);
  }
  if (f.outcome === "deferred") {
    r.verdict = "needs_review";
    r.requiredYears = null;
    r.remedy = "Arkansas sealing after probation or deferral (separate first-offender statutes may apply)";
    r.reasons.push("Arkansas handles deferred or probation-first cases under separate first-offender laws that this screen does not cover.");
    r.reasons.push(ATTORNEY);
    return guard(f, r);
  }

  // convicted
  if (f.level === "misdemeanor" || f.level === "violation") {
    const listed = ["violent", "sex", "dwi", "family_violence"].includes(f.category);
    if (f.category === "other_excluded") {
      r.verdict = "needs_review";
      r.requiredYears = null;
      r.reasons.push("You marked this offense as excluded. Some misdemeanors (for example certain commercial-driver traffic offenses) cannot be sealed (16-90-1405).");
      r.reasons.push(ATTORNEY);
      return guard(f, r);
    }
    if (listed) {
      r.requiredYears = 5;
      r.reasons.push("Listed misdemeanors (negligent homicide, 3rd-degree battery, indecent exposure, public sexual indecency, 4th-degree sexual assault, 3rd-degree domestic battering, misdemeanor DWI) need 5 years after the sentence is complete (16-90-1405).");
      if (f.years >= 5) {
        r.verdict = "possibly_eligible";
        r.reasons.push("Your 5-year wait appears met. Confirm your exact offense is on the list and not barred elsewhere.");
      } else {
        r.verdict = "likely_not_eligible";
        r.blockers.push(`About ${5 - f.years} more year(s) needed before the 5-year wait is met.`);
      }
      if (f.category === "sex") r.reasons.push("If you must register as a sex offender, tell the court; the petition asks about it.");
      return guard(f, r);
    }
    r.requiredYears = 0;
    r.verdict = "likely_eligible";
    r.reasons.push(`Most Arkansas ${f.level === "violation" ? "violations" : "misdemeanors"} can be sealed once the sentence, costs, restitution and any license requirements are done (16-90-1405).`);
    r.reasons.push("Act 680 of 2019 says you may file 60 days after finishing; the 2023 ACIC form lists no extra wait. If you finished less than 60 days ago, wait.");
    return guard(f, r);
  }

  // felony conviction
  r.reasons.push("Felony sealing needs no more than one prior felony conviction (same episode counts as one) and the court must find it serves justice (16-90-1406, 16-90-1415).");
  r.reasons.push("A felony is not sealable if you served any part of it as an inmate in the Division of Correction (16-90-1408, as amended by Act 341 of 2021).");
  if (f.category === "sex") {
    r.verdict = "likely_not_eligible";
    r.requiredYears = null;
    r.blockers.push("Felony sex offenses cannot be sealed in Arkansas (16-90-1408).");
    return guard(f, r);
  }
  if (f.category === "other_excluded") {
    r.verdict = "likely_not_eligible";
    r.requiredYears = null;
    r.blockers.push("You marked this offense as excluded; offenses listed in 16-90-1408 cannot be sealed.");
    return guard(f, r);
  }
  const cls = parseArClass(f.felonyClass);
  if (!cls) {
    r.verdict = "needs_review";
    r.requiredYears = null;
    r.reasons.push("Felony class is needed (Class Y, A, B, C, D or unclassified). Add felony_class to get a sharper answer.");
    return guard(f, r);
  }
  if (cls === "Y") {
    r.verdict = "likely_not_eligible";
    r.requiredYears = null;
    r.blockers.push("Class Y felonies cannot be sealed (16-90-1408).");
    return guard(f, r);
  }
  if (cls === "A" || cls === "B") {
    r.verdict = "needs_review";
    r.requiredYears = 5;
    r.reasons.push(`Class ${cls} felonies are generally not sealable, except certain drug offenses under 5-64-401 et seq. (16-90-1406, 16-90-1408).`);
    r.reasons.push(ATTORNEY);
    return guard(f, r);
  }
  // C, D, unclassified
  const violent = f.category === "violent" || f.category === "family_violence";
  r.requiredYears = 5;
  if (violent) {
    r.reasons.push("A violent Class C or D felony needs 5 years after the sentence is complete (Act 341 of 2021), and some violent felonies are barred outright (16-90-1408, 5-4-501(d)(2)).");
    r.verdict = f.years >= 5 ? "needs_review" : "likely_not_eligible";
    if (f.years < 5) r.blockers.push(`About ${5 - f.years} more year(s) needed before the 5-year wait is met.`);
    else r.reasons.push(ATTORNEY);
    return guard(f, r);
  }
  if (f.category === "dwi") {
    r.verdict = "needs_review";
    r.reasons.push("Felony DWI sealing depends on details this screen does not cover.");
    r.reasons.push(ATTORNEY);
    return guard(f, r);
  }
  if (f.years >= 5) {
    r.verdict = "possibly_eligible";
    r.reasons.push(`Your ${cls === "unclassified" ? "unclassified" : "Class " + cls} felony is a sealable type and 5 or more years have passed.`);
  } else {
    r.verdict = "needs_review";
    r.met = null;
    r.reasons.push("Act 341 of 2021 text lets nonviolent Class C or D felonies be sealed right after the sentence is complete; the 2013 and 2019 text required 5 years. Confirm the current rule.");
    r.reasons.push(ATTORNEY);
  }
  return guard(f, r);
}

// ---------------------------------------------------------------------------
// TEXAS
// Orders of nondisclosure, Tex. Gov't Code ch. 411 subch. E-1 (verified 2026-12-29
// against the OCA Overview of Orders of Nondisclosure, rev. Aug. 2026):
//   411.074 bars anyone ever convicted/deferred for: sex-offender-registration
//     offenses, aggravated kidnapping, murder, capital murder, trafficking,
//     injury to child/elderly/disabled, abandoning/endangering a child,
//     25.07/25.072 violations, stalking, or any family-violence offense; also bars
//     a new conviction/deferral (other than fine-only traffic) during the wait.
//   411.072  deferred, certain nonviolent misdemeanors: court considers it at
//     discharge (no petition), not for DWI/BWI or listed chapters.
//   411.0725 deferred: misdemeanor immediately; misdemeanor under Penal Code ch.
//     20, 21, 22, 25, 42, 43, 46: 2 years; felony: 5 years.
//   411.073  misdemeanor community supervision after conviction: immediately;
//     listed chapters: 2 years.
//   411.0735 misdemeanor conviction: fine-only immediately; otherwise 2 years.
//   411.0736 DWI conviction (Class B, BAC < 0.15, no accident): 3 years with
//     6+ months interlock, else 5. 411.0731 DWI community supervision: 2 or 5.
// Expunction, Tex. Code Crim. Proc. ch. 55A (recodified from art. 55.01): the
//   statute page could not be loaded from a primary source here on 2026-12-29,
//   so expunction paths return needs_review (acquittal: possibly_eligible).
// ---------------------------------------------------------------------------
function texas(f) {
  const ndCites = [CITES.TX_OCA_ND, CITES.TX_GOV411];
  const exCites = [CITES.TX_CCP55A];
  const nextSteps = [...STEPS_COMMON];
  const r = { reasons: [], blockers: [], nextSteps };

  // Expunction paths
  if (f.outcome === "acquitted" || f.outcome === "dismissed" || f.outcome === "not_charged") {
    r.remedy = "Texas expunction (Code of Criminal Procedure ch. 55A)";
    r.citations = exCites;
    nextSteps.push("File a petition for expunction in a district court in the county of arrest.");
    if (f.outcome === "acquitted") {
      r.verdict = "possibly_eligible";
      r.requiredYears = 0;
      r.reasons.push("An acquittal is a classic ground for expunction in Texas, with no waiting period.");
      r.reasons.push("It may not apply if you were convicted of another offense from the same criminal episode.");
    } else if (f.outcome === "not_charged") {
      const req = f.level === "violation" ? 0.5 : f.level === "misdemeanor" ? 1 : 3;
      r.requiredYears = req;
      r.verdict = "needs_review";
      r.reasons.push(`If no charge was filed, expunction usually waits ${f.level === "violation" ? "180 days (Class C)" : f.level === "misdemeanor" ? "1 year (Class A or B)" : "3 years (felony)"} from arrest, or until the statute of limitations runs.`);
    } else {
      r.requiredYears = null;
      r.verdict = "needs_review";
      r.reasons.push("A dismissed case can often be expunged, but timing depends on why it was dismissed, pretrial diversion, and the statute of limitations.");
      r.reasons.push("If expunction is not available, a dismissal after deferred adjudication may qualify for an order of nondisclosure instead.");
    }
    r.reasons.push(ATTORNEY);
    return guard(f, r);
  }

  r.citations = ndCites;
  nextSteps.push("File a petition for an order of nondisclosure in the court that handled your case (OCA has model forms).");
  r.reasons.push("Nondisclosure is barred if you were convicted or got deferred adjudication for another offense (other than fine-only traffic) during the waiting period (411.074).");

  // 411.074 hard exclusions
  if (f.category === "sex" || f.category === "family_violence" || f.category === "other_excluded") {
    r.remedy = "Texas order of nondisclosure (Gov't Code ch. 411 subch. E-1)";
    r.verdict = "likely_not_eligible";
    r.requiredYears = null;
    r.blockers.push(
      f.category === "sex"
        ? "Offenses that require sex offender registration are barred from nondisclosure (411.074)."
        : f.category === "family_violence"
          ? "Any family-violence offense, or an affirmative family-violence finding, bars nondisclosure (411.074)."
          : "You marked this offense as excluded; 411.074 bars murder, aggravated kidnapping, trafficking, injury to a child/elderly/disabled person, stalking and others."
    );
    return guard(f, r);
  }
  if (f.category === "violent") {
    r.reasons.push("Some violent offenses are barred (murder, aggravated kidnapping, injury to a child/elderly/disabled person); others, like many assaults under Penal Code ch. 22, carry a 2-year wait.");
  }

  if (f.outcome === "deferred") {
    r.remedy = "Texas order of nondisclosure after deferred adjudication (Gov't Code 411.072 / 411.0725)";
    if (f.category === "dwi") {
      r.verdict = "needs_review";
      r.requiredYears = null;
      r.reasons.push("Deferred adjudication for DWI is handled by its own nondisclosure rules that this screen does not cover.");
      r.reasons.push(ATTORNEY);
      return guard(f, r);
    }
    if (f.level === "felony") {
      r.requiredYears = 5;
      r.reasons.push("Felony deferred adjudication: petition on or after the 5th anniversary of discharge and dismissal (411.0725).");
      if (f.years >= 5) {
        r.verdict = f.category === "violent" ? "needs_review" : "possibly_eligible";
        r.reasons.push("For a felony the court must also find nondisclosure is in the best interest of justice.");
      } else {
        r.verdict = "likely_not_eligible";
        r.blockers.push(`About ${5 - f.years} more year(s) needed before the 5-year wait is met.`);
      }
      return guard(f, r);
    }
    if (f.level === "violation") {
      r.requiredYears = 0;
      r.verdict = "possibly_eligible";
      r.remedy = "Texas nondisclosure after deferred (411.0725); Class C deferred may also qualify for expunction (CCP ch. 55A)";
      r.citations = [...ndCites, ...exCites];
      r.reasons.push("A Class C deferred disposition may qualify for nondisclosure right after dismissal, and possibly expunction; the expunction rule needs attorney review.");
      return guard(f, r);
    }
    // misdemeanor deferred
    r.requiredYears = 2;
    r.reasons.push("Misdemeanor deferred: most qualify right after discharge and dismissal; offenses under Penal Code ch. 20, 21, 22, 25, 42, 43 or 46 wait 2 years (411.0725). Some nonviolent ones are handled automatically at discharge (411.072).");
    if (f.years >= 2) {
      r.verdict = f.category === "violent" ? "needs_review" : "likely_eligible";
    } else {
      r.verdict = f.category === "violent" ? "needs_review" : "possibly_eligible";
      r.met = null;
      if (f.category !== "violent") r.reasons.push("You may be able to file now if your offense is not in one of the listed chapters.");
    }
    return guard(f, r);
  }

  // convicted
  if (f.level === "felony") {
    r.remedy = "Texas order of nondisclosure (Gov't Code ch. 411 subch. E-1)";
    r.verdict = "likely_not_eligible";
    r.requiredYears = null;
    r.blockers.push("Texas nondisclosure generally does not cover felony convictions; only deferred adjudication felonies qualify (411.0725).");
    r.reasons.push("Narrow exceptions exist, such as for some human trafficking victims; ask an attorney.");
    return guard(f, r);
  }
  if (f.category === "dwi") {
    r.remedy = "Texas nondisclosure for certain DWI convictions (Gov't Code 411.0731 / 411.0736)";
    r.requiredYears = 5;
    r.reasons.push("Only a first Class B DWI with BAC under 0.15 and no accident involving another person qualifies.");
    r.reasons.push("Wait: 5 years after the sentence (3 with 6+ months of ignition interlock), or after community supervision 5 years (2 with interlock).");
    if (f.years >= 5) {
      r.verdict = "possibly_eligible";
    } else if (f.years >= 2) {
      r.verdict = "possibly_eligible";
      r.met = null;
      r.reasons.push("Your wait may be met only if you had an ignition interlock for 6 months or longer.");
    } else {
      r.verdict = "likely_not_eligible";
      r.blockers.push("At least 2 years must pass even in the shortest DWI path.");
    }
    return guard(f, r);
  }
  if (f.level === "violation") {
    r.remedy = "Texas nondisclosure for a fine-only misdemeanor conviction (Gov't Code 411.0735)";
    r.requiredYears = 0;
    r.verdict = "possibly_eligible";
    r.reasons.push("A fine-only misdemeanor conviction can qualify once the sentence is complete (411.0735).");
    r.reasons.push("Many people skip filing for Class C tickets; check whether it shows on background checks first.");
    return guard(f, r);
  }
  // misdemeanor conviction
  r.remedy = "Texas order of nondisclosure for a misdemeanor conviction (Gov't Code 411.073 / 411.0735)";
  r.requiredYears = 2;
  r.reasons.push("After probation (community supervision): immediately, or 2 years for Penal Code ch. 20, 21, 22, 25, 42, 43, 46 (411.073). After jail or fine: 2 years (411.0735).");
  if (f.years >= 2) {
    r.verdict = f.category === "violent" ? "needs_review" : "possibly_eligible";
  } else {
    r.verdict = f.category === "violent" ? "needs_review" : "possibly_eligible";
    r.met = null;
    r.reasons.push("You may qualify now only if you had probation and the offense is not in a listed chapter.");
  }
  return guard(f, r);
}

// ---------------------------------------------------------------------------
// ARIZONA
// A.R.S. 13-911 (verified 2026-12-29 at azleg.gov/ars/13/00911.htm):
//   A(2), A(3): dismissed, not guilty, or no charges filed: may petition; no
//     waiting period stated.
//   E: after completing nonmonetary terms and discharge: class 2/3 felony 10 years;
//     class 4/5/6 felony 5 years; class 1 misdemeanor 3 years; class 2/3
//     misdemeanor 2 years; petty offense or vacated (13-909) immediately.
//     No period is listed for a class 1 felony.
//   A(1), G: all fines, fees and restitution must be paid.
//   N: court may not rule while a charge is pending.
//   O: not eligible: dangerous offense (13-105), dangerous crime against children
//     (13-705), serious/violent/aggravated felony (13-706), deadly weapon or
//     serious physical injury element, sex trafficking (13-1307), class 2-5
//     felonies in chapter 14 (sexual offenses) or 35.1.
// A.R.S. 13-905 set aside is noted as an alternative remedy (not screened).
// ---------------------------------------------------------------------------
function parseAzClass(s) {
  const m = s.toLowerCase().match(/([1-6])/);
  return m ? Number(m[1]) : null;
}

function arizona(f) {
  const remedy = "Arizona sealing (A.R.S. 13-911)";
  const citations = [CITES.AZ_911, CITES.AZ_905, CITES.AZ_COURTS];
  const nextSteps = [...STEPS_COMMON, "File a petition to seal in the court where the case was filed (or where you first appeared).", "Pay all fines, fees and restitution before filing."];
  const r = { remedy, citations, nextSteps, reasons: [], blockers: [] };
  const setAside = "Alternative: you may also ask the sentencing court to set aside the conviction under A.R.S. 13-905.";

  if (f.outcome === "acquitted" || f.outcome === "dismissed" || f.outcome === "not_charged") {
    r.requiredYears = 0;
    r.verdict = "likely_eligible";
    r.reasons.push(
      f.outcome === "not_charged"
        ? "Arizona lets you petition to seal an arrest when no charges were filed (13-911(A)(3))."
        : "Arizona lets you petition to seal charges that were dismissed or ended in a not-guilty verdict (13-911(A)(2))."
    );
    r.reasons.push("The statute lists no waiting period for these outcomes, and certain fees are waived (13-911(H), (I)).");
    return guard(f, r);
  }
  if (f.outcome === "deferred") {
    r.verdict = "needs_review";
    r.requiredYears = null;
    r.reasons.push("If a deferred prosecution or diversion ended in dismissal, use the dismissed path; if it ended in a conviction, use the conviction path.");
    r.reasons.push(ATTORNEY);
    return guard(f, r);
  }

  // convicted
  r.reasons.push("Waiting periods start after you finish all nonmonetary terms and the court discharges you (13-911(E)).");
  if (f.category === "violent" || f.category === "other_excluded") {
    r.verdict = "likely_not_eligible";
    r.requiredYears = null;
    r.blockers.push("Dangerous, serious, violent or aggravated offenses, and offenses involving a deadly weapon or serious physical injury, cannot be sealed (13-911(O)).");
    r.reasons.push(setAside);
    return guard(f, r);
  }
  if (f.category === "sex") {
    if (f.level === "felony") {
      r.verdict = "likely_not_eligible";
      r.requiredYears = null;
      r.blockers.push("Class 2 to 5 felonies under chapter 14 (sexual offenses) and sex trafficking cannot be sealed (13-911(O)).");
      r.reasons.push(setAside);
      return guard(f, r);
    }
    r.reasons.push("Misdemeanor sex offenses are not on the excluded list, but the court has discretion; get advice.");
  }
  if (f.category === "dwi") r.reasons.push("DUI convictions are not on the excluded list in 13-911(O), but aggravated DUI and license issues need review.");
  if (f.category === "family_violence") r.reasons.push("Domestic violence offenses are not excluded as a group, but any with a weapon or serious injury element are (13-911(O)).");

  const cls = parseAzClass(f.felonyClass);
  let req;
  if (f.level === "violation") {
    req = 0;
    r.reasons.push("Petty offenses can be sealed immediately after discharge (13-911(E)(6)).");
  } else if (f.level === "misdemeanor") {
    if (cls === 2 || cls === 3) {
      req = 2;
      r.reasons.push("Class 2 or 3 misdemeanor: 2 years (13-911(E)(4)).");
    } else {
      req = 3;
      r.reasons.push(cls === 1 ? "Class 1 misdemeanor: 3 years (13-911(E)(3))." : "Misdemeanor class not given, so this uses the longer 3-year class 1 wait (class 2 and 3 need 2 years).");
    }
  } else {
    if (cls === 1) {
      r.verdict = "likely_not_eligible";
      r.requiredYears = null;
      r.blockers.push("13-911(E) lists no waiting period for a class 1 felony, so it does not appear sealable.");
      r.reasons.push(setAside);
      return guard(f, r);
    }
    if (cls === 2 || cls === 3) {
      req = 10;
      r.reasons.push(`Class ${cls} felony: 10 years (13-911(E)(1)).`);
    } else if (cls >= 4) {
      req = 5;
      r.reasons.push(`Class ${cls} felony: 5 years (13-911(E)(2)).`);
    } else {
      req = 10;
      r.reasons.push("Felony class not given, so this uses the longer 10-year wait (class 4 to 6 felonies need 5 years).");
    }
    r.reasons.push("Dangerous offenses (13-105), dangerous crimes against children (13-705), and serious, violent or aggravated felonies (13-706) cannot be sealed (13-911(O)).");
  }
  r.requiredYears = req;
  if (f.years >= req) {
    r.verdict = "possibly_eligible";
    r.reasons.push("Your waiting period appears met. The court decides whether sealing is in the interest of justice.");
  } else {
    r.verdict = "likely_not_eligible";
    r.blockers.push(`About ${req - f.years} more year(s) needed before the ${req}-year wait is met.`);
  }
  if (f.level === "felony" && cls === null && f.years >= 5 && f.years < 10) {
    r.verdict = "needs_review";
    r.reasons.push("If your felony was class 4, 5 or 6, your 5-year wait is met. Add felony_class to confirm.");
  }
  r.reasons.push(setAside);
  return guard(f, r);
}

// ---------------------------------------------------------------------------
// Entry point. Never throws.
// ---------------------------------------------------------------------------
export function checkEligibility(input) {
  try {
    const f = normalize(input);
    if (!f.ok) return f;
    const handler = { AR: arkansas, TX: texas, AZ: arizona }[f.state];
    return makeResult(f, handler(f));
  } catch (err) {
    return { ok: false, error: "Could not screen this input.", field: "input" };
  }
}

export default { RULES_VERSION, SUPPORTED_STATES, DISCLAIMER, describeInputs, checkEligibility };
