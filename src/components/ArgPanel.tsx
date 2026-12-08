import type { ArgDef } from "../args";
import type { ArgValues } from "../App";

const BARE = "__BARE__";

interface Props {
  args: ArgDef[];
  values: ArgValues;
  onChange: (flag: string, v: string | boolean) => void;
}

export default function ArgPanel({ args, values, onChange }: Props) {
  if (args.length === 0) {
    return <div className="empty">该分组暂无参数</div>;
  }
  return (
    <div className="arg-list">
      {args.map((def) => (
        <ArgRow key={def.flag} def={def} value={values[def.flag]} onChange={onChange} />
      ))}
    </div>
  );
}

function ArgRow({
  def,
  value,
  onChange,
}: {
  def: ArgDef;
  value: string | boolean | undefined;
  onChange: (flag: string, v: string | boolean) => void;
}) {
  const enabled =
    def.type === "bool"
      ? value === true
      : value !== undefined && value !== false && value !== "";
  const isBare = value === BARE;

  return (
    <div className={`arg-row ${enabled ? "enabled" : ""}`}>
      <div className="arg-meta">
        <div className="arg-name">
          <span>{def.label}</span>
          <span className="arg-flag">{def.flag}</span>
          {def.bareable && enabled && (
            <span className="badge bare">{isBare ? "无值" : "带值"}</span>
          )}
        </div>
        <div className="arg-desc">{def.desc}</div>
      </div>
      <div className="arg-ctrl">
        {def.type === "bool" && (
          <button
            className={`switch ${value === true ? "on" : ""}`}
            onClick={() => onChange(def.flag, value !== true)}
            aria-label={def.label}
          />
        )}

        {def.type === "enum" && !def.bareable && (
          <select
            className="ctrl-select"
            value={typeof value === "string" ? value : ""}
            onChange={(e) => onChange(def.flag, e.target.value)}
          >
            <option value="">默认{def.def ? ` (${def.def})` : ""}</option>
            {def.options?.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        )}

        {def.type === "enum" && def.bareable && (
          <>
            <select
              className="ctrl-select"
              value={typeof value === "string" && value !== BARE ? value : ""}
              onChange={(e) => onChange(def.flag, e.target.value || BARE)}
            >
              <option value="">默认</option>
              {def.options?.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
            <BareToggle flag={def.flag} isBare={isBare} onChange={onChange} />
          </>
        )}

        {def.type === "number" && (
          <input
            className="ctrl-input num"
            type="number"
            placeholder={def.placeholder}
            value={typeof value === "string" ? value : ""}
            onChange={(e) => onChange(def.flag, e.target.value)}
          />
        )}

        {def.type === "string" && (
          <>
            <input
              className="ctrl-input"
              placeholder={def.bareable && isBare ? "（不带值）" : def.placeholder}
              value={typeof value === "string" && value !== BARE ? value : ""}
              onChange={(e) => onChange(def.flag, e.target.value || (def.bareable ? BARE : ""))}
              disabled={def.bareable && isBare}
            />
            {def.bareable && (
              <BareToggle flag={def.flag} isBare={isBare} onChange={onChange} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** 可选值参数：切换「带值 / 不带值」 */
function BareToggle({
  flag,
  isBare,
  onChange,
}: {
  flag: string;
  isBare: boolean;
  onChange: (flag: string, v: string | boolean) => void;
}) {
  return (
    <button
      className="btn sm ghost bare-toggle"
      onClick={() => onChange(flag, isBare ? "" : BARE)}
      title={isBare ? "当前为不带值写法，点击改为带值" : "改为不带值的写法"}
    >
      {isBare ? "有值" : "无值"}
    </button>
  );
}
