export type PackagePayer = 'SENDER' | 'RECEIVER';

export interface PackageHistoryEntry {
  status: string;
  at: string;
}

export interface ParsedPackageMeta {
  clientNotes: string;
  pin: string | null;
  payer: PackagePayer;
  pickupTime: string;
  adminNote: string;
  history: PackageHistoryEntry[];
}

export function generatePackagePin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export function parsePackageNotes(raw?: string | null): ParsedPackageMeta {
  const text = raw || '';
  let pin: string | null = null;
  let payer: PackagePayer = 'SENDER';
  let pickupTime = '';
  let adminNote = '';
  const history: PackageHistoryEntry[] = [];

  const lines = text.split('\n');
  const cleanLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    const pinMatch = trimmed.match(/^\[PIN:(\d{4})\]$/);
    if (pinMatch) {
      pin = pinMatch[1];
      continue;
    }
    const payerMatch = trimmed.match(/^\[PEYE:(EKSPEDITE|DESTINATE)\]$/);
    if (payerMatch) {
      payer = payerMatch[1] === 'DESTINATE' ? 'RECEIVER' : 'SENDER';
      continue;
    }
    const timeMatch = trimmed.match(/^\[LE:(.*)\]$/);
    if (timeMatch) {
      pickupTime = timeMatch[1].trim();
      continue;
    }
    const adminMatch = trimmed.match(/^\[ADMIN:(.*)\]$/);
    if (adminMatch) {
      adminNote = adminMatch[1].trim();
      continue;
    }
    const histMatch = trimmed.match(/^\[HIST:(.*)\]$/);
    if (histMatch) {
      const entries = histMatch[1].split('|').filter(Boolean);
      for (const e of entries) {
        const idx = e.indexOf('@');
        if (idx > 0) {
          history.push({ status: e.slice(0, idx), at: e.slice(idx + 1) });
        }
      }
      continue;
    }
    cleanLines.push(line);
  }

  return {
    clientNotes: cleanLines.join('\n').trim(),
    pin,
    payer,
    pickupTime,
    adminNote,
    history,
  };
}

export function serializePackageNotes(opts: {
  clientNotes?: string;
  pin?: string | null;
  payer?: PackagePayer;
  pickupTime?: string;
  adminNote?: string;
  history?: PackageHistoryEntry[];
}): string | undefined {
  const parts: string[] = [];
  if (opts.clientNotes && opts.clientNotes.trim()) {
    parts.push(opts.clientNotes.trim());
  }
  if (opts.pin) {
    parts.push(`[PIN:${opts.pin}]`);
  }
  if (opts.payer) {
    parts.push(`[PEYE:${opts.payer === 'RECEIVER' ? 'DESTINATE' : 'EKSPEDITE'}]`);
  }
  if (opts.pickupTime && opts.pickupTime.trim()) {
    parts.push(`[LE:${opts.pickupTime.trim()}]`);
  }
  if (opts.adminNote && opts.adminNote.trim()) {
    parts.push(`[ADMIN:${opts.adminNote.trim().replace(/\n/g, ' ')}]`);
  }
  if (opts.history && opts.history.length > 0) {
    const encoded = opts.history.map(h => `${h.status}@${h.at}`).join('|');
    parts.push(`[HIST:${encoded}]`);
  }
  return parts.length > 0 ? parts.join('\n') : undefined;
}
