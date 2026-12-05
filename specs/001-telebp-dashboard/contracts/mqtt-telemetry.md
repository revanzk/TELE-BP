# Contract: MQTT Telemetry & Device Status

**Feature**: `001-telebp-dashboard` | **Transport**: MQTT over WebSocket (`wss://` prod, `ws://` local dev)

## Topics

| Topic | Direction | QoS | Retained | Description |
|-------|-----------|-----|----------|-------------|
| `telebp/<deviceId>/tekanan` | Device → Dashboard | 0 | No | 4 Hz cuff pressure telemetry |
| `telebp/<deviceId>/status` | Device → Dashboard | 1 | Yes | `online` or `offline` (LWT) |
| `telebp/<deviceId>/cmd` | Dashboard → Device | 1 | No | Control commands (v2: zero calibration) |

## Telemetry Payload (`telebp/<deviceId>/tekanan`)

### Current Firmware (Phase 0 Baseline)
```json
{
  "tekanan": 12.3,
  "selisih_raw": 43050,
  "batas_tercapai": false
}
```

### Extended Firmware (Phase 0 Target)
```json
{
  "tekanan": 12.3,
  "selisih_raw": 43050,
  "batas_tercapai": false,
  "ts": 1764655200123,
  "seq": 1042,
  "fw": "0.2.0"
}
```

### Validation Rules
- `tekanan`: required finite number.
- `selisih_raw`: required number.
- `batas_tercapai`: required boolean.
- `ts`, `seq`, `fw`: optional; when `seq` is present, gaps (`seq !== prevSeq + 1`) increment `lostPacketCount`.
- Invalid JSON or schema mismatch: increment `malformedPacketCount`, push to `DiagnosticLog`, and ignore for chart/3D state.
