// ============================================================
// EditableNumber.jsx — Inline-edit numeric value (revert on failure)
// Comma formatting kila baada ya tarakimu 3, cursor inabaki mahali.
// Display mode inatumia "en-US" ili comma ionekane kila mahali.
// ============================================================
import React, { useState, useEffect, useRef } from "react";
import { Check, X, Pencil, Loader2, AlertTriangle } from "lucide-react";
import { COLORS } from "../../shared/constants.js";

function formatWithCommas(value) {
  if (value === "" || value === null || value === undefined) return "";
  const digits = String(value).replace(/[^0-9]/g, "");
  if (!digits) return "";
  return Number(digits).toLocaleString("en-US");
}

// Inaandika formatted value na kurekebisha cursor position.
function applyFormattedInput(e, setDraft) {
  const input = e.target;
  const cursorPos = input.selectionStart ?? 0;
  const oldValue = input.value;
  const raw = oldValue.replace(/[^0-9]/g, "");

  const digitsBeforeCursor = oldValue
    .slice(0, cursorPos)
    .replace(/[^0-9]/g, "").length;

  const formatted = raw ? Number(raw).toLocaleString("en-US") : "";
  setDraft(formatted);

  requestAnimationFrame(() => {
    if (!input) return;
    let newPos = 0;
    let seen = 0;
    for (let i = 0; i < formatted.length; i++) {
      if (/\d/.test(formatted[i])) {
        if (seen === digitsBeforeCursor) break;
        seen++;
      }
      newPos = i + 1;
    }
    if (digitsBeforeCursor >= raw.length) newPos = formatted.length;
    try {
      input.setSelectionRange(newPos, newPos);
    } catch (_) {
      /* input might be unmounted */
    }
  });
}

export default function EditableNumber({ value, onSave, min = 1, max = 8760, suffix = "", disabled = false }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(formatWithCommas(value));
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState("");
  const inputRef = useRef(null);

  useEffect(() => { setDraft(formatWithCommas(value)); }, [value]);
  useEffect(() => {
    if (editing && inputRef.current) { inputRef.current.focus(); inputRef.current.select(); }
  }, [editing]);

  const startEdit = () => {
    if (disabled) return;
    setDraft(formatWithCommas(value));
    setLocalError("");
    setEditing(true);
  };
  const cancel = () => {
    setEditing(false);
    setDraft(formatWithCommas(value));
    setLocalError("");
  };

  const commit = async () => {
    const num = Number(String(draft).replace(/[^0-9]/g, ""));
    if (!Number.isFinite(num) || num < min || num > max) { cancel(); return; }
    if (num === Number(value)) { setEditing(false); return; }
    setSaving(true);
    setLocalError("");
    try {
      const res = await onSave(num);
      if (res && typeof res === "object" && res.ok === false) {
        setDraft(formatWithCommas(value));
        setLocalError(res.error?.data?.detail || res.error?.message || "Save failed");
        return;
      }
      setEditing(false);
    } catch (err) {
      setDraft(formatWithCommas(value));
      setLocalError(err?.message || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") { e.preventDefault(); commit(); }
    else if (e.key === "Escape") { e.preventDefault(); cancel(); }
  };

  if (!editing) {
    return (
      <button
        type="button"
        onClick={startEdit}
        disabled={disabled}
        className="group flex items-center gap-1.5 text-sm font-semibold text-primary hover:text-gold-ink transition-colors disabled:opacity-50"
      >
        {/* FIX: "en-US" ili comma ionekane kila mahali */}
        <span>{Number(value ?? 0).toLocaleString("en-US")}{suffix ? ` ${suffix}` : ""}</span>
        <Pencil size={12} className="opacity-0 group-hover:opacity-100 transition-opacity" />
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          value={draft}
          onChange={(e) => {
            applyFormattedInput(e, setDraft);
            if (localError) setLocalError("");
          }}
          onKeyDown={handleKeyDown}
          onBlur={commit}
          disabled={saving}
          className="w-20 rounded-md border px-2 py-1 text-sm text-center outline-none focus:border-gold"
          style={{ borderColor: localError ? COLORS.rust : COLORS.sandLine }}
        />
        {suffix && <span className="text-xs text-muted">{suffix}</span>}
        {saving ? (
          <Loader2 size={12} className="animate-spin text-muted" />
        ) : (
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={commit} className="p-1 text-green hover:bg-green/10 rounded">
            <Check size={12} />
          </button>
        )}
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={cancel} disabled={saving} className="p-1 text-muted hover:text-rust rounded">
          <X size={12} />
        </button>
      </div>
      {localError && (
        <p className="text-xs font-semibold flex items-center gap-1" style={{ color: COLORS.rust }}>
          <AlertTriangle size={10} /> {localError}
        </p>
      )}
    </div>
  );
}