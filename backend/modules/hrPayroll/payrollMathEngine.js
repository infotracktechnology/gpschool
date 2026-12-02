/**
 * HR & Payroll Decimal-Safe Financial & Statutory Engine (India Labour Code Ready)
 * All monetary math runs strictly in integer paise (1 INR = 100 paise) — zero floating-point drift.
 */

export const toPaise = (rupees) => {
  if (rupees === null || rupees === undefined || rupees === '') return 0;
  const str = String(rupees).trim();
  const neg = str.startsWith('-');
  const clean = neg ? str.slice(1) : str;
  const [wholeRaw, fracRaw = ''] = clean.split('.');
  const whole = parseInt(wholeRaw || '0', 10) || 0;
  const fracPadded = (fracRaw + '00').slice(0, 3);
  let frac = parseInt(fracPadded.slice(0, 2), 10) || 0;
  if (parseInt(fracPadded[2] || '0', 10) >= 5) frac += 1;
  const total = whole * 100 + frac;
  return neg ? -total : total;
};

export const fromPaise = (paise) => {
  const n = Math.round(Number(paise) || 0);
  return Number((n / 100).toFixed(2));
};

export const formatInrFromPaise = (paise) => `₹${fromPaise(paise).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Integer percentage of paise: pct = 12.5 => basis points = 1250 */
export const pctOfPaise = (amountPaise, pct, roundMode = 'round') => {
  const a = BigInt(Math.round(Number(amountPaise) || 0));
  const bps = BigInt(Math.round(Number(pct || 0) * 100)); // e.g., 12% = 1200, 0.75% = 75
  const numerator = a * bps;
  const divisor = 10000n;
  if (roundMode === 'ceil') {
    if (numerator <= 0n) return 0;
    return Number((numerator + divisor - 1n) / divisor);
  }
  const half = divisor / 2n;
  if (numerator >= 0n) return Number((numerator + half) / divisor);
  return -Number(((-numerator) + half) / divisor);
};

/** Masking helpers for PII/KYC/Banking security */
export const maskPan = (pan) => {
  if (!pan) return '';
  const s = String(pan).trim().toUpperCase();
  if (s.length <= 4) return '****';
  return `${s.slice(0, 2)}*****${s.slice(-3)}`;
};

export const maskAadhaar = (val) => {
  if (!val) return '';
  const digits = String(val).replace(/\D/g, '');
  if (digits.length < 4) return 'XXXX-XXXX-XXXX';
  return `XXXX-XXXX-${digits.slice(-4)}`;
};

export const maskAccountNo = (acc) => {
  if (!acc) return '';
  const s = String(acc).trim();
  if (s.length <= 4) return 'XXXX';
  return `${'X'.repeat(Math.max(4, s.length - 4))}${s.slice(-4)}`;
};

/**
 * India Labour Code 50% Wage Rule:
 * Excluded allowances exceeding 50% of total remuneration must be added back to statutory Wages Base.
 * @param {Array<{code:string, amount_paise:number, is_wage_component:boolean}>} earnings
 * @param {number} minWagePct default 50
 */
export const computeWageRule50Pct = (earnings = [], minWagePct = 50) => {
  let wageIncludedPaise = 0;
  let excludedAllowancesPaise = 0;
  for (const item of earnings) {
    const amt = Math.max(0, Math.round(Number(item.amount_paise) || 0));
    if (item.is_wage_component) wageIncludedPaise += amt;
    else excludedAllowancesPaise += amt;
  }
  const totalRemunerationPaise = wageIncludedPaise + excludedAllowancesPaise;
  const minRequiredWagePaise = pctOfPaise(totalRemunerationPaise, minWagePct, 'ceil');
  const wageRuleAdjusted = totalRemunerationPaise > 0 && wageIncludedPaise < minRequiredWagePaise;
  const statutoryWageBasePaise = wageRuleAdjusted ? minRequiredWagePaise : wageIncludedPaise;
  const excessAllowanceAddBackPaise = wageRuleAdjusted ? minRequiredWagePaise - wageIncludedPaise : 0;

  return {
    wageIncludedPaise,
    excludedAllowancesPaise,
    totalRemunerationPaise,
    statutoryWageBasePaise,
    excessAllowanceAddBackPaise,
    wageRuleAdjusted,
  };
};

/**
 * Decimal-safe Pro-Rata & LOP Math using Half-Day Integer Units (avoids 0.5 float errors)
 */
export const computeLopProRata = ({ earnings = [], daysInMonth = 30, lopDays = 0, minWagePct = 50 }) => {
  const safeDays = Math.max(1, Math.round(Number(daysInMonth) || 30));
  const totalHalfUnits = safeDays * 2;
  const lopHalfUnits = Math.min(totalHalfUnits, Math.max(0, Math.round(Number(lopDays || 0) * 2)));
  const paidHalfUnits = Math.max(0, totalHalfUnits - lopHalfUnits);
  const paidDays = paidHalfUnits / 2;
  const effectiveLopDays = lopHalfUnits / 2;

  let fullGrossPaise = 0;
  let earnedGrossPaise = 0;
  const proRatedEarnings = earnings.map((e) => {
    const full = Math.max(0, Math.round(Number(e.amount_paise) || 0));
    const earned = Math.round((full * paidHalfUnits) / totalHalfUnits);
    fullGrossPaise += full;
    earnedGrossPaise += earned;
    return {
      ...e,
      full_amount_paise: full,
      amount_paise: earned,
    };
  });

  const lopDeductionPaise = Math.max(0, fullGrossPaise - earnedGrossPaise);
  const earnedWageInfo = computeWageRule50Pct(proRatedEarnings, minWagePct);

  return {
    daysInMonth: safeDays,
    lopDays: effectiveLopDays,
    paidDays,
    fullGrossPaise,
    earnedGrossPaise,
    lopDeductionPaise,
    proRatedEarnings,
    earnedStatutoryWageBasePaise: earnedWageInfo.statutoryWageBasePaise,
    wageRuleAdjusted: earnedWageInfo.wageRuleAdjusted,
    excessAllowanceAddBackPaise: earnedWageInfo.excessAllowanceAddBackPaise,
  };
};

/** EPF calculation respecting statutory ₹15,000 ceiling toggle */
export const computeEpf = ({
  earnedWageBasePaise,
  epfEmployeePct = 12,
  epfEmployerPct = 12,
  epfWageCeilingPaise = 1500000,
  enforceCeiling = true,
  employeeOptCeiling = true,
}) => {
  const applyCeiling = Boolean(enforceCeiling && employeeOptCeiling && epfWageCeilingPaise > 0);
  const pfWagePaise = applyCeiling
    ? Math.min(Math.max(0, earnedWageBasePaise), epfWageCeilingPaise)
    : Math.max(0, earnedWageBasePaise);
  return {
    pfWagePaise,
    employeePfPaise: pctOfPaise(pfWagePaise, epfEmployeePct, 'round'),
    employerPfPaise: pctOfPaise(pfWagePaise, epfEmployerPct, 'round'),
  };
};

/** ESIC calculation against monthly threshold (e.g., ₹21,000) */
export const computeEsi = ({
  fullMonthlyGrossPaise,
  earnedGrossPaise,
  esiThresholdPaise = 2100000,
  esiEmployeePct = 0.75,
  esiEmployerPct = 3.25,
  isApplicable = true,
}) => {
  if (!isApplicable || fullMonthlyGrossPaise <= 0 || fullMonthlyGrossPaise > esiThresholdPaise) {
    return { eligible: false, employeeEsiPaise: 0, employerEsiPaise: 0 };
  }
  return {
    eligible: true,
    employeeEsiPaise: pctOfPaise(earnedGrossPaise, esiEmployeePct, 'ceil'),
    employerEsiPaise: pctOfPaise(earnedGrossPaise, esiEmployerPct, 'ceil'),
  };
};

/** Configurable State PT slab evaluator: slabs = [{ min_paise, max_paise|null, tax_paise }] */
export const computeProfessionalTax = (earnedGrossPaise, ptSlabs = []) => {
  if (!Array.isArray(ptSlabs) || ptSlabs.length === 0 || earnedGrossPaise <= 0) return 0;
  for (const slab of ptSlabs) {
    const minP = Number(slab.min_paise ?? toPaise(slab.min_rupees || 0));
    const maxP = slab.max_paise !== null && slab.max_paise !== undefined
      ? Number(slab.max_paise)
      : (slab.max_rupees !== null && slab.max_rupees !== undefined ? toPaise(slab.max_rupees) : null);
    if (earnedGrossPaise >= minP && (maxP === null || earnedGrossPaise <= maxP)) {
      return Math.round(Number(slab.tax_paise ?? toPaise(slab.tax_rupees || 0)));
    }
  }
  return 0;
};

/** Progressive Annual TDS Calculator (Old vs New Regime) + 4% Cess */
export const computeMonthlyTds = ({
  monthlyEarnedGrossPaise,
  regime = 'NEW',
  standardDeductionNewPaise = 7500000, // ₹75,000
  standardDeductionOldPaise = 5000000, // ₹50,000
  declarations = {},
  newSlabs = DEFAULT_NEW_TDS_SLABS,
  oldSlabs = DEFAULT_OLD_TDS_SLABS,
}) => {
  const annualGross = Math.max(0, monthlyEarnedGrossPaise) * 12;
  const isOld = String(regime || 'NEW').toUpperCase() === 'OLD';
  const stdDed = isOld ? standardDeductionOldPaise : standardDeductionNewPaise;

  let ch6a = 0;
  if (isOld) {
    const c80 = Math.min(15000000, Math.max(0, Number(declarations.section_80c_paise || 0))); // cap ₹1.5L
    const d80 = Math.min(7500000, Math.max(0, Number(declarations.section_80d_paise || 0)));
    const hraEx = Math.max(0, Number(declarations.hra_rent_paise || 0));
    const homeInt = Math.min(20000000, Math.max(0, Number(declarations.home_loan_interest_paise || 0)));
    const otherEx = Math.max(0, Number(declarations.other_exemptions_paise || 0));
    ch6a = c80 + d80 + hraEx + homeInt + otherEx;
  }

  const taxableAnnual = Math.max(0, annualGross - stdDed - ch6a);
  const slabs = isOld ? oldSlabs : newSlabs;

  // Section 87A rebate check: New <= ₹7,00,000, Old <= ₹5,00,000
  const rebateLimit = isOld ? 50000000 : 70000000;
  if (taxableAnnual <= rebateLimit) return { taxableAnnualPaise: taxableAnnual, annualTaxPaise: 0, monthlyTdsPaise: 0 };

  let baseTax = 0;
  for (const s of slabs) {
    const minP = Number(s.min_paise);
    const maxP = s.max_paise !== null && s.max_paise !== undefined ? Number(s.max_paise) : Infinity;
    if (taxableAnnual > minP) {
      const slice = Math.min(taxableAnnual, maxP) - minP;
      baseTax += pctOfPaise(slice, s.rate_pct, 'round');
    }
  }
  const cess = pctOfPaise(baseTax, 4, 'round');
  const annualTaxPaise = baseTax + cess;
  const monthlyTdsPaise = Math.round(annualTaxPaise / 12);
  return { taxableAnnualPaise: taxableAnnual, annualTaxPaise, monthlyTdsPaise };
};

/** Gratuity Calculator with India Labour Code Fixed-Term (1 year) vs Permanent (5 year) Rule */
export const computeGratuity = ({
  lastDrawnWagePaise,
  joiningDate,
  separationDate = new Date().toISOString().slice(0, 10),
  employmentCategory = 'PERMANENT',
  permMinYears = 5,
  fixedTermMinYears = 1,
}) => {
  if (!joiningDate || lastDrawnWagePaise <= 0) {
    return { eligible: false, serviceYears: 0, completedYears: 0, gratuityPaise: 0 };
  }
  const start = new Date(joiningDate);
  const end = new Date(separationDate);
  const diffDays = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 86400000));
  const serviceYears = Number((diffDays / 365.25).toFixed(2));
  const isFixedTerm = String(employmentCategory || '').toUpperCase() === 'FIXED_TERM';
  const minYears = isFixedTerm ? fixedTermMinYears : permMinYears;
  const eligible = serviceYears >= minYears;

  if (!eligible) {
    return { eligible: false, serviceYears, completedYears: Math.floor(serviceYears), gratuityPaise: 0 };
  }
  // Standard formula: 15/26 * lastDrawnWage * completed years (with >=6 months rounding up; fixed-term pro-rata if >=1 yr)
  const exactRemainderMonths = (diffDays % 365) / 30.4375;
  const completedYears = isFixedTerm
    ? Math.max(1, Math.round(serviceYears))
    : Math.floor(serviceYears) + (exactRemainderMonths >= 6 ? 1 : 0);

  const rawGratuity = Math.round((lastDrawnWagePaise * 15 * completedYears) / 26);
  const capPaise = 200000000; // ₹20,00,000 ceiling
  const gratuityPaise = Math.min(capPaise, rawGratuity);
  return { eligible: true, serviceYears, completedYears, gratuityPaise };
};

/** Full Monthly Payslip Calculator orchestrating LOP, 50% Wage Rule, Statutory Rules, Loans, Arrears, Reimbursements */
export const calculatePayslipPaise = ({
  earnings = [],
  customDeductions = [],
  daysInMonth = 30,
  lopDays = 0,
  arrearsPaise = 0,
  reimbursementPaise = 0,
  overtimePaise = 0,
  loanEmiPaise = 0,
  statutoryRule = {},
  employee = {},
  taxDeclaration = {},
}) => {
  const minWagePct = Number(statutoryRule.wage_rule_min_pct || 50);
  const proRata = computeLopProRata({ earnings, daysInMonth, lopDays, minWagePct });

  const totalGrossPaise = proRata.earnedGrossPaise + Math.max(0, arrearsPaise) + Math.max(0, reimbursementPaise) + Math.max(0, overtimePaise);
  const epf = computeEpf({
    earnedWageBasePaise: proRata.earnedStatutoryWageBasePaise,
    epfEmployeePct: Number(statutoryRule.epf_employee_pct ?? 12),
    epfEmployerPct: Number(statutoryRule.epf_employer_pct ?? 12),
    epfWageCeilingPaise: Number(statutoryRule.epf_wage_ceiling_paise ?? 1500000),
    enforceCeiling: statutoryRule.enforce_epf_ceiling !== undefined ? Boolean(statutoryRule.enforce_epf_ceiling) : true,
    employeeOptCeiling: employee.epf_wage_ceiling_opt !== undefined ? Boolean(employee.epf_wage_ceiling_opt) : true,
  });

  const esi = computeEsi({
    fullMonthlyGrossPaise: proRata.fullGrossPaise,
    earnedGrossPaise: proRata.earnedGrossPaise + Math.max(0, overtimePaise),
    esiThresholdPaise: Number(statutoryRule.esi_wage_threshold_paise ?? 2100000),
    esiEmployeePct: Number(statutoryRule.esi_employee_pct ?? 0.75),
    esiEmployerPct: Number(statutoryRule.esi_employer_pct ?? 3.25),
    isApplicable: employee.esic_applicable !== undefined ? Boolean(employee.esic_applicable) : true,
  });

  const ptSlabs = safeParseJson(statutoryRule.pt_slabs_json, DEFAULT_PT_SLABS);
  const ptPaise = computeProfessionalTax(proRata.earnedGrossPaise, ptSlabs);

  const newSlabs = safeParseJson(statutoryRule.tds_new_regime_slabs_json, DEFAULT_NEW_TDS_SLABS);
  const oldSlabs = safeParseJson(statutoryRule.tds_old_regime_slabs_json, DEFAULT_OLD_TDS_SLABS);
  const tds = computeMonthlyTds({
    monthlyEarnedGrossPaise: proRata.earnedGrossPaise + Math.max(0, Math.round(arrearsPaise / 12)),
    regime: employee.tax_regime || taxDeclaration.regime || 'NEW',
    standardDeductionNewPaise: Number(statutoryRule.standard_deduction_new_paise ?? 7500000),
    standardDeductionOldPaise: Number(statutoryRule.standard_deduction_old_paise ?? 5000000),
    declarations: taxDeclaration,
    newSlabs,
    oldSlabs,
  });

  const customDedTotalPaise = customDeductions.reduce((s, d) => s + Math.max(0, Math.round(Number(d.amount_paise) || 0)), 0);
  const totalDeductionsPaise = epf.employeePfPaise + esi.employeeEsiPaise + ptPaise + tds.monthlyTdsPaise + Math.max(0, loanEmiPaise) + customDedTotalPaise;
  const netSalaryPaise = Math.max(0, totalGrossPaise - totalDeductionsPaise);
  const gratuityAccrualPaise = pctOfPaise(proRata.earnedStatutoryWageBasePaise, 4.81, 'round');
  const employerContribPaise = epf.employerPfPaise + esi.employerEsiPaise + gratuityAccrualPaise;

  return {
    ...proRata,
    arrearsPaise,
    reimbursementPaise,
    overtimePaise,
    loanEmiPaise,
    totalGrossPaise,
    pfAmountPaise: epf.employeePfPaise,
    employerPfPaise: epf.employerPfPaise,
    esiAmountPaise: esi.employeeEsiPaise,
    employerEsiPaise: esi.employerEsiPaise,
    ptAmountPaise: ptPaise,
    tdsAmountPaise: tds.monthlyTdsPaise,
    gratuityAccrualPaise,
    employerContribPaise,
    customDeductionsPaise: customDedTotalPaise,
    totalDeductionsPaise,
    netSalaryPaise,
  };
};

function safeParseJson(val, fallback) {
  if (!val) return fallback;
  if (typeof val !== 'string') return val;
  try { return JSON.parse(val); } catch { return fallback; }
}

export const DEFAULT_PT_SLABS = [
  { min_paise: 0, max_paise: 1500000, tax_paise: 0 },
  { min_paise: 1500001, max_paise: 2000000, tax_paise: 15000 },
  { min_paise: 2000001, max_paise: null, tax_paise: 20000 },
];

export const DEFAULT_NEW_TDS_SLABS = [
  { min_paise: 0, max_paise: 30000000, rate_pct: 0 },
  { min_paise: 30000000, max_paise: 70000000, rate_pct: 5 },
  { min_paise: 70000000, max_paise: 100000000, rate_pct: 10 },
  { min_paise: 100000000, max_paise: 120000000, rate_pct: 15 },
  { min_paise: 120000000, max_paise: 150000000, rate_pct: 20 },
  { min_paise: 150000000, max_paise: null, rate_pct: 30 },
];

export const DEFAULT_OLD_TDS_SLABS = [
  { min_paise: 0, max_paise: 25000000, rate_pct: 0 },
  { min_paise: 25000000, max_paise: 50000000, rate_pct: 5 },
  { min_paise: 50000000, max_paise: 100000000, rate_pct: 20 },
  { min_paise: 100000000, max_paise: null, rate_pct: 30 },
];
