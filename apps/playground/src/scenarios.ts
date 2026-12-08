// One SDK instance shared by every scenario. Each scenario only supplies schemas and
// its own minimize function.
import { createDataShadow, type ExecutionMode, type Schema } from "../../../packages/sdk/src";
import { parseStatement, SAMPLE_STATEMENT } from "./statement";
import "./privacy"; // installs the page-wide firewall before any request is made

export const ds = createDataShadow({ isOnline: () => navigator.onLine });

export type ScenarioResult = {
  headline: string;
  referenceLabel: string;
  rows: { label: string; you: string; reference: string; verdict: "good" | "warn" | "info" }[];
  receivedFields: string[];
  received: Record<string, unknown>;
};

/** An empty copy of a sample record: same fields, no values. */
export function blankOf(sample: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(sample).map(([k, v]) => [k, typeof v === "number" ? 0 : Array.isArray(v) ? [] : ""]));
}

/** One empty row for each list field, so "+ Add row" works on an empty list. */
export function rowTemplates(sample: Record<string, unknown>): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [k, v] of Object.entries(sample)) {
    if (Array.isArray(v) && v[0] && typeof v[0] === "object") out[k] = Object.fromEntries(Object.entries(v[0] as Record<string, unknown>).map(([c, x]) => [c, typeof x === "number" ? 0 : ""]));
  }
  return out;
}

export interface Scenario {
  id: string;
  label: string;
  app: string; // the kind of app integrating the SDK
  question: string; // what the app wants to compute
  sample: Record<string, unknown>;
  task: string;
  leakTask: string;
  leakNote: string;
  hint: string;
  /** Human-readable list of what the browser computes before anything is sent. */
  transforms: string[];
  /** Banking only: accepts a bank statement CSV. */
  acceptsStatement?: boolean;
  /** Shows a Submit button and the receiving system's view. */
  form?: boolean;
  /** Name of the receiving system, e.g. "lender". */
  receiver?: string;
  formTitle?: string;
  formSub?: string;
  submitLabel?: string;
  /** Plain-language field names for the UI. */
  labels?: Record<string, string>;
  /** Which payload keys each input field turns into (for the receipt). */
  derives?: Record<string, string[]>;
  config: { inputs: Schema; payload: Schema; mode: ExecutionMode };
}

async function callApi<T>(path: string, payload: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "X-DataShadow": "guarded" }, body: JSON.stringify(payload) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Server rejected request (${res.status})`);
  return data as T;
}

const countBy = <T,>(items: T[], key: (t: T) => string, weight: (t: T) => number = () => 1) =>
  items.reduce<Record<string, number>>((acc, t) => {
    acc[key(t)] = (acc[key(t)] ?? 0) + weight(t);
    return acc;
  }, {});

const avg = (xs: number[]) => Math.round((xs.reduce((s, x) => s + x, 0) / Math.max(xs.length, 1)) * 10) / 10;

type Txn = { category: string; amount: number };
type Customer = { transactions: Txn[]; email: string };

const banking: Scenario = {
  id: "banking",
  label: "Banking",
  app: "Personal finance app",
  question: "How does my spending compare with people like me?",
  sample: {
    name: "Rahul Sharma",
    email: "rahul@example.com",
    phone: "+91 98765 43210",
    pan: "ABCDE1234F",
    notes: "Call me on 9123456780 after 6pm",
    transactions: parseStatement(SAMPLE_STATEMENT),
  },
  task: "customer-insights",
  form: true,
  receiver: "analytics server",
  formTitle: "Your bank statement",
  formSub: "Upload a statement or edit the rows. Everything is saved only in this browser.",
  submitLabel: "Get spending insights",
  labels: { name: "Full name", pan: "PAN", notes: "Notes", transactions: "Transactions" },
  derives: { transactions: ["totals"] },
  leakTask: "customer-insights-leak",
  leakNote: "A buggy task tries to sneak the customer's email into its payload.",
  hint: 'Upload your own bank statement CSV, or type a phone number into "notes" and watch it get escalated.',
  transforms: ["Every transaction → one total per category", "Descriptions, UPI IDs, dates → dropped", "Name, email, phone, PAN → never leave"],
  acceptsStatement: true,
  config: {
    inputs: { name: "PII", email: "PII", phone: "PII", pan: "PII", notes: "PUBLIC", transactions: "SENSITIVE" },
    payload: { totals: "AGGREGATED" },
    mode: "REMOTE_ALLOWED",
  },
};
const bankMinimize = (c: Customer) => ({ totals: countBy(c.transactions, (t) => t.category, (t) => t.amount) });

type Vital = { restingHr: number; systolic: number; diastolic: number; sleepHours: number };
type Patient = { dob: string; vitals: Vital[]; diagnosisNotes: string };

const ageBand = (dob: string) => {
  if (!dob) return "unknown";
  const age = Math.floor((Date.now() - new Date(dob).getTime()) / (365.25 * 24 * 3600 * 1000));
  if (!Number.isFinite(age) || age < 0 || age > 120) throw new Error("Invalid date of birth");
  if (age >= 70) return "70+";
  const lo = Math.floor(age / 10) * 10;
  return `${String(lo).padStart(2, "0")}-${String(lo + 9).padStart(2, "0")}`;
};

const healthcare: Scenario = {
  id: "healthcare",
  label: "Healthcare",
  app: "Health tracking app",
  question: "Are my weekly vitals within healthy ranges for my age?",
  sample: {
    fullName: "Ananya Iyer",
    abhaId: "91-2345-6789-0123",
    dob: "1991-03-14",
    phone: "+91 99887 66554",
    diagnosisNotes: "Type 2 diabetes, on metformin. Emergency contact: daughter, 9876501234.",
    vitals: [
      { day: "Mon", restingHr: 82, systolic: 132, diastolic: 86, sleepHours: 5.5 },
      { day: "Tue", restingHr: 78, systolic: 128, diastolic: 84, sleepHours: 6.5 },
      { day: "Wed", restingHr: 80, systolic: 130, diastolic: 85, sleepHours: 6 },
      { day: "Thu", restingHr: 76, systolic: 126, diastolic: 82, sleepHours: 7 },
      { day: "Fri", restingHr: 84, systolic: 134, diastolic: 88, sleepHours: 5 },
    ],
  },
  task: "vitals-check",
  form: true,
  receiver: "health service",
  formTitle: "Your health profile",
  formSub: "Your identity, notes and daily readings. Everything is saved only in this browser.",
  submitLabel: "Check my vitals",
  labels: { fullName: "Full name", abhaId: "Health ID (ABHA)", dob: "Date of birth", phone: "Phone", diagnosisNotes: "Doctor's notes", vitals: "Daily readings" },
  derives: { dob: ["ageBand"], vitals: ["avgRestingHr", "avgSystolic", "avgDiastolic", "avgSleepHours"] },
  leakTask: "vitals-check-leak",
  leakNote: "A buggy task tries to attach the patient's diagnosis notes.",
  hint: "Change a heart rate or the date of birth: only the average and the 10-year age band ever leave.",
  transforms: ["Exact date of birth → 10-year age band", "5 daily readings → 4 weekly averages", "Name, ABHA ID, diagnosis → never leave"],
  config: {
    inputs: { fullName: "PII", abhaId: "PII", dob: "PII", phone: "PII", diagnosisNotes: "SENSITIVE", vitals: "SENSITIVE" },
    // Generalized, not just filtered: exact DOB becomes a 10-year band, daily readings become weekly averages.
    payload: { ageBand: "AGGREGATED", avgRestingHr: "AGGREGATED", avgSystolic: "AGGREGATED", avgDiastolic: "AGGREGATED", avgSleepHours: "AGGREGATED" },
    mode: "REMOTE_ALLOWED",
  },
};
const healthMinimize = (p: Patient) => ({
  ageBand: ageBand(p.dob),
  avgRestingHr: avg(p.vitals.map((v) => v.restingHr)),
  avgSystolic: avg(p.vitals.map((v) => v.systolic)),
  avgDiastolic: avg(p.vitals.map((v) => v.diastolic)),
  avgSleepHours: avg(p.vitals.map((v) => v.sleepHours)),
});

type Shopper = { browsing: { category: string }[]; purchases: { category: string }[]; shippingAddress: string };

const ecommerce: Scenario = {
  id: "ecommerce",
  label: "E-commerce",
  app: "Online store",
  question: "What products should we recommend to this shopper?",
  sample: {
    name: "Vikram Nair",
    email: "vikram.nair@example.com",
    shippingAddress: "Flat 4B, Palm Grove, Indiranagar, Bengaluru 560038",
    cardNumber: "4111 1111 1111 1111",
    browsing: [
      { product: "Noise-cancelling headphones", category: "Electronics" },
      { product: "Smartwatch", category: "Electronics" },
      { product: "Yoga mat", category: "Fitness" },
      { product: "Atomic Habits", category: "Books" },
      { product: "USB-C charger", category: "Electronics" },
      { product: "Running shoes", category: "Fitness" },
    ],
    purchases: [
      { category: "Books", amount: 499 },
      { category: "Electronics", amount: 2999 },
    ],
  },
  task: "recommendations",
  form: true,
  receiver: "store server",
  formTitle: "Your shopper profile",
  formSub: "Your details and browsing history. Everything is saved only in this browser.",
  submitLabel: "Get recommendations",
  labels: { name: "Full name", shippingAddress: "Shipping address", cardNumber: "Card number", browsing: "Browsing history", purchases: "Purchases" },
  derives: { browsing: ["interests"], purchases: ["interests"] },
  leakTask: "recommendations-leak",
  leakNote: "A buggy task tries to include the shipping address.",
  hint: "Edit the browsing history: only per-category counts reach the server.",
  transforms: ["Products viewed and bought → interest count per category", "Address and card → never leave", "Name and email → never leave"],
  config: {
    inputs: { name: "PII", email: "PII", shippingAddress: "PII", cardNumber: "SENSITIVE", browsing: "SENSITIVE", purchases: "SENSITIVE" },
    payload: { interests: "AGGREGATED" },
    mode: "REMOTE_ALLOWED",
  },
};
const shopMinimize = (s: Shopper) => ({ interests: countBy([...s.browsing, ...s.purchases], (x) => x.category) });

type Applicant = { fullName: string; email: string; phone: string; pan: string; city: string; monthlyIncome: number; loanAmount: number };

const incomeBand = (m: number) => (m < 25000 ? "under 25k" : m < 50000 ? "25k-50k" : m < 100000 ? "50k-1L" : m < 200000 ? "1L-2L" : "2L+");
const loanBand = (l: number) => (l < 200000 ? "under 2L" : l < 500000 ? "2L-5L" : l < 1000000 ? "5L-10L" : "10L+");

const loan: Scenario = {
  id: "loan",
  label: "Loan form",
  app: "Loan app",
  question: "Am I likely to be eligible for this loan?",
  sample: {
    fullName: "Priya Menon",
    email: "priya.menon@example.com",
    phone: "+91 98450 12345",
    pan: "BNZPM2501F",
    city: "Kochi",
    monthlyIncome: 85000,
    loanAmount: 750000,
  },
  task: "loan-check",
  form: true,
  receiver: "lender",
  formTitle: "Fill in the application",
  formSub: "Like any loan website. Everything you type is saved only in this browser.",
  submitLabel: "Submit application",
  leakTask: "loan-check-leak",
  leakNote: "A buggy task tries to attach the applicant's phone number.",
  hint: "Change the income or loan amount. Only a band and a rounded ratio ever leave.",
  transforms: ["Exact income → income band", "Exact loan → loan band", "Income and loan → one rounded ratio", "Name, email, phone, PAN, city → never leave"],
  labels: { fullName: "Full name", email: "Email", phone: "Phone", pan: "PAN", city: "City", monthlyIncome: "Monthly income (₹)", loanAmount: "Loan amount (₹)" },
  derives: { monthlyIncome: ["incomeBand", "loanToIncome"], loanAmount: ["loanBand", "loanToIncome"] },
  config: {
    inputs: { fullName: "PII", email: "PII", phone: "PII", pan: "PII", city: "SENSITIVE", monthlyIncome: "SENSITIVE", loanAmount: "SENSITIVE" },
    payload: { incomeBand: "AGGREGATED", loanBand: "AGGREGATED", loanToIncome: "AGGREGATED" },
    mode: "REMOTE_ALLOWED",
  },
};
const loanMinimize = (a: Applicant) => ({
  incomeBand: incomeBand(a.monthlyIncome),
  loanBand: loanBand(a.loanAmount),
  loanToIncome: Math.round((a.loanAmount / Math.max(a.monthlyIncome * 12, 1)) * 4) / 4, // nearest 0.25
});

function register<In, P>(s: Scenario, endpoint: string, minimize: (input: In) => P, leak: (input: In) => Record<string, unknown>) {
  ds.registerTask({
    name: s.task,
    ...s.config,
    minimize,
    remote: (payload: P) => callApi<ScenarioResult>(endpoint, payload),
  });
  ds.registerTask({
    name: s.leakTask,
    ...s.config,
    minimize: leak,
    remote: async () => ({}),
  });
}

register<Customer, ReturnType<typeof bankMinimize>>(banking, "/api/insights", bankMinimize, (c) => ({ ...bankMinimize(c), contact: c.email }));
register<Patient, ReturnType<typeof healthMinimize>>(healthcare, "/api/health", healthMinimize, (p) => ({ ...healthMinimize(p), notes: p.diagnosisNotes }));
register<Shopper, ReturnType<typeof shopMinimize>>(ecommerce, "/api/recommend", shopMinimize, (s) => ({ ...shopMinimize(s), address: s.shippingAddress }));

register<Applicant, ReturnType<typeof loanMinimize>>(loan, "/api/loan", loanMinimize, (a) => ({ ...loanMinimize(a), contact: a.phone }));

export const SCENARIOS: Scenario[] = [loan, banking, healthcare, ecommerce];
