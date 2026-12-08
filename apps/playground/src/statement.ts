// Parses a bank statement CSV entirely in the browser and categorises each
// transaction with simple keyword rules. Nothing here touches the network.

export type Transaction = { date: string; description: string; category: string; amount: number };

const RULES: [string, RegExp][] = [
  ["Food", /zomato|swiggy|restaurant|cafe|domino|mcdonald|starbucks|kfc|pizza|eatsure/i],
  ["Grocery", /bigbasket|blinkit|zepto|dmart|grocer|instamart|jiomart/i],
  ["Travel", /uber|ola|rapido|irctc|makemytrip|indigo|metro|petrol|fuel|redbus|cleartrip/i],
  ["Shopping", /amazon|flipkart|myntra|ajio|meesho|nykaa|decathlon/i],
  ["Bills", /electricity|airtel|jio|vodafone|bescom|rent|broadband|recharge|gas|water bill|insurance/i],
  ["Health", /pharmacy|apollo|medplus|hospital|clinic|1mg|pharmeasy|diagnostic/i],
  ["Entertainment", /netflix|spotify|hotstar|bookmyshow|prime video|youtube|pvr|inox/i],
];

export const categorise = (description: string) => RULES.find(([, re]) => re.test(description))?.[0] ?? "Other";

/** Minimal CSV line splitter that respects quoted fields. */
function splitLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === "," && !quoted) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

export function parseStatement(csv: string): Transaction[] {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error("The CSV needs a header row and at least one transaction.");
  const header = splitLine(lines[0]).map((h) => h.toLowerCase());
  const col = (re: RegExp) => header.findIndex((h) => re.test(h));
  const iDate = col(/date/);
  const iDesc = col(/desc|narration|particular|details|remark/);
  const iAmt = col(/amount|debit|withdrawal/);
  if (iDesc < 0 || iAmt < 0) throw new Error('Could not find "Description" and "Amount" columns in the header.');

  const txs: Transaction[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitLine(line);
    const amount = Math.abs(Number((cells[iAmt] ?? "").replace(/[₹,\s]/g, "")));
    if (!Number.isFinite(amount) || amount === 0) continue; // skip credits/blank rows
    const description = cells[iDesc] ?? "";
    txs.push({ date: iDate >= 0 ? cells[iDate] ?? "" : "", description, category: categorise(description), amount });
  }
  if (!txs.length) throw new Error("No debit transactions found in this file.");
  return txs;
}

export const SAMPLE_STATEMENT = `Date,Description,Amount
2026-11-02,ZOMATO ORDER 88213,412
2026-11-03,UBER TRIP BLR,286
2026-11-05,AMAZON PAY INDIA,1899
2026-11-06,UPI/9988776655@ybl/Ravi Kumar,2500
2026-11-08,BESCOM ELECTRICITY,1340
2026-11-10,SWIGGY INSTAMART,764
2026-11-12,NETFLIX SUBSCRIPTION,649
2026-11-15,APOLLO PHARMACY,530
2026-11-18,IRCTC TICKET,1215
2026-11-21,BLINKIT GROCERY,982
2026-11-24,"STARBUCKS, INDIRANAGAR",380
2026-11-27,AIRTEL BROADBAND,999`;
