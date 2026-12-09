// Mirror TypesTx: every type is present, even without visible events.
const labels = [
  "威胁事件", "身份欺骗", "规则配置", "主动检测", "应用接入",
  "威胁阻断", "资产", "报告与审计", "系统设置",
];

export function auditTypeChoices(events: Partial<Record<number, string[]>> = {}) {
  return labels.map((logTypeName, index) => ({
    logType: index + 1,
    logTypeName,
    eventNameList: events[index + 1] ?? [],
  }));
}
