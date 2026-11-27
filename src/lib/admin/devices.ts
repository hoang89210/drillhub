import type { AlertRule, DataSnapshot, IotApiKeyRecord, IotDeviceConfig, RigStatus } from "@/lib/domain/types";
import { DEFAULT_SILENCE_MINUTES } from "@/lib/ingest/iotMapping";

export interface DeviceRow {
  deviceId: string;
  rigCode?: string;
  rigStatus?: RigStatus;
  lastSeenAt?: string;
  minutesAgo?: number;
  kind: "device" | "gateway";
  label?: string;
  /** Effective IoT-silence threshold and where it comes from. */
  silenceMinutes: number;
  silenceSource: "device" | "rule";
  fieldMap: IotDeviceConfig["fieldMap"];
  configured: boolean;
  activeKeys: number;
  lastKeyUseAt?: string;
}

/** Devices = every rig with an iot_device_id + every configured device/gateway (even unlinked). */
export function buildDeviceRows(snap: DataSnapshot, rules: AlertRule[], keys: IotApiKeyRecord[], now = new Date()): DeviceRow[] {
  const ruleMin = Number(rules.find((r) => r.kind === "iot_silence")?.params?.minutes ?? DEFAULT_SILENCE_MINUTES);
  const cfgs = new Map((snap.iotDevices ?? []).map((d) => [d.deviceId, d]));
  const ids = new Set<string>([...snap.rigs.map((r) => r.iotDeviceId).filter((x): x is string => !!x), ...cfgs.keys()]);
  return [...ids]
    .map((deviceId) => {
      const rig = snap.rigs.find((r) => r.iotDeviceId === deviceId);
      const cfg = cfgs.get(deviceId);
      const active = keys.filter((k) => k.deviceId === deviceId && !k.revokedAt);
      const lastUse = active.map((k) => k.lastUsedAt).filter((x): x is string => !!x).sort().pop();
      return {
        deviceId,
        rigCode: rig?.code,
        rigStatus: rig?.status,
        lastSeenAt: rig?.lastSeenAt,
        minutesAgo: rig?.lastSeenAt ? Math.max(0, Math.round((now.getTime() - Date.parse(rig.lastSeenAt)) / 60_000)) : undefined,
        kind: cfg?.kind ?? "device",
        label: cfg?.label,
        silenceMinutes: cfg?.silenceMinutes ?? ruleMin,
        silenceSource: cfg ? ("device" as const) : ("rule" as const),
        fieldMap: cfg?.fieldMap ?? {},
        configured: !!cfg,
        activeKeys: active.length,
        lastKeyUseAt: lastUse,
      };
    })
    .sort((a, b) => (a.rigCode ?? "~").localeCompare(b.rigCode ?? "~") || a.deviceId.localeCompare(b.deviceId));
}
