export interface OutputDeviceDescriptor {
  deviceId: string;
  label?: string;
  groupId?: string;
}

export interface OutputGainConfig {
  streamDeviceId: string | null;
  headphoneDeviceId: string | null;
  streamOutputGain: number;
  headphoneOutputGain: number;
  outputDevices?: readonly OutputDeviceDescriptor[];
}

export interface ResolvedOutputGains {
  stream: number;
  headphone: number;
  streamSuppressedForOverlap: boolean;
}

const normalizeDeviceId = (deviceId: string | null): string =>
  !deviceId || deviceId === 'default' ? 'default' : deviceId;

const clampGain = (gain: number): number => Math.min(Math.max(gain, 0), 1);

const pickLongestUniqueLabelMatch = (
  candidates: readonly OutputDeviceDescriptor[],
  predicate: (label: string, candidate: OutputDeviceDescriptor) => boolean,
): string | null => {
  let bestMatches: OutputDeviceDescriptor[] = [];
  let bestLength = 0;

  for (const candidate of candidates) {
    const label = candidate.label?.trim() ?? '';
    if (!label || !predicate(label, candidate)) continue;

    if (label.length > bestLength) {
      bestLength = label.length;
      bestMatches = [candidate];
    } else if (label.length === bestLength) {
      bestMatches.push(candidate);
    }
  }

  return bestMatches.length === 1 ? bestMatches[0].deviceId : null;
};

export function resolveEffectiveDeviceId(
  deviceId: string | null,
  outputDevices?: readonly OutputDeviceDescriptor[],
): string {
  const normalized = normalizeDeviceId(deviceId);
  if (normalized !== 'default' && normalized !== 'communications') {
    return normalized;
  }

  if (!outputDevices || outputDevices.length === 0) {
    return normalized;
  }

  const concrete = outputDevices.filter(
    (d) => Boolean(d.deviceId) && d.deviceId !== 'default' && d.deviceId !== 'communications',
  );
  if (concrete.length === 0) {
    return normalized;
  }

  const alias = outputDevices.find((d) => d.deviceId === normalized);
  if (!alias) {
    return normalized === 'default' && concrete.length === 1 ? concrete[0].deviceId : normalized;
  }

  const aliasLabel = alias.label?.trim() ?? '';
  const aliasGroupId = alias.groupId?.trim() ?? '';
  const sameGroup = aliasGroupId ? concrete.filter((d) => d.groupId === aliasGroupId) : [];
  const primaryPool = sameGroup.length > 0 ? sameGroup : concrete;

  if (aliasLabel) {
    const isWrappedMatch = (label: string) =>
      aliasLabel === label
      || aliasLabel.endsWith(` - ${label}`)
      || aliasLabel.endsWith(` — ${label}`)
      || aliasLabel.endsWith(` – ${label}`)
      || aliasLabel.endsWith(`: ${label}`)
      || aliasLabel.endsWith(`：${label}`)
      || aliasLabel.endsWith(`(${label})`)
      || aliasLabel.endsWith(`（${label}）`);

    const primaryWrapped = pickLongestUniqueLabelMatch(primaryPool, isWrappedMatch);
    if (primaryWrapped) return primaryWrapped;

    if (primaryPool !== concrete) {
      const fallbackWrapped = pickLongestUniqueLabelMatch(concrete, isWrappedMatch);
      if (fallbackWrapped) return fallbackWrapped;
    }

    if (sameGroup.length > 0) {
      const sameGroupSubstring = pickLongestUniqueLabelMatch(
        sameGroup,
        (label) => aliasLabel.includes(label),
      );
      if (sameGroupSubstring) return sameGroupSubstring;
    }
  }

  if (sameGroup.length === 1 && (!aliasLabel || !sameGroup[0].label?.trim() || !aliasLabel.includes(' - '))) {
    return sameGroup[0].deviceId;
  }

  return normalized;
}

export function areOutputDevicesOverlapping(
  streamDeviceId: string | null,
  headphoneDeviceId: string | null,
  outputDevices?: readonly OutputDeviceDescriptor[],
): boolean {
  return (
    resolveEffectiveDeviceId(streamDeviceId, outputDevices)
    === resolveEffectiveDeviceId(headphoneDeviceId, outputDevices)
  );
}

export function resolveOutputGains(config: OutputGainConfig): ResolvedOutputGains {
  const stream = clampGain(config.streamOutputGain);
  const headphone = clampGain(config.headphoneOutputGain);
  const streamSuppressedForOverlap = stream > 0
    && headphone > 0
    && areOutputDevicesOverlapping(
      config.streamDeviceId,
      config.headphoneDeviceId,
      config.outputDevices,
    );

  return {
    stream: streamSuppressedForOverlap ? 0 : stream,
    headphone,
    streamSuppressedForOverlap,
  };
}

export function resolveNativeStartDelays(
  offsetMs: number,
  dualOutputAudible: boolean,
): { stream: number; headphone: number } {
  if (!dualOutputAudible || !Number.isFinite(offsetMs)) {
    return { stream: 0, headphone: 0 };
  }

  if (offsetMs > 0) {
    return { stream: 0, headphone: offsetMs };
  }

  return { stream: Math.abs(offsetMs), headphone: 0 };
}

export function resolveNativeCompletionRole(
  offsetMs: number,
  dualOutputAudible: boolean,
): 'stream' | 'headphone' {
  return dualOutputAudible && offsetMs < 0 ? 'stream' : 'headphone';
}
