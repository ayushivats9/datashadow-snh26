// Installs the DataShadow firewall for the whole page and keeps a live network log.
import { createFirewall, type NetworkRecord, type Secret } from "../../../packages/sdk/src";

let activeSecrets: Secret[] = [];
/** The App calls this whenever the user's data changes, so the firewall knows what to protect. */
export const setActiveSecrets = (s: Secret[]) => {
  activeSecrets = s;
};

export const networkLog: NetworkRecord[] = [];
const listeners = new Set<() => void>();

export const firewall = createFirewall({
  secrets: () => activeSecrets,
  onRecord: (r) => {
    networkLog.push(r);
    listeners.forEach((l) => l());
  },
});
firewall.install();

export function onNetwork(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearNetworkLog() {
  networkLog.length = 0;
  listeners.forEach((l) => l());
}
