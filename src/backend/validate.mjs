/**
 * B3.1 - Validation centralisée des entrées API.
 */
import { Errors } from "./errors.mjs";

const isInt = (v) => Number.isInteger(v) || (typeof v === "string" && /^-?\d+$/.test(v.trim()));
const toInt = (v) => (typeof v === "number" ? v : parseInt(String(v).trim(), 10));

export const V = {
  required(value, label = "valeur") {
    if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) {
      throw Errors.validation(`${label} requis.`);
    }
    return value;
  },
  string(value, { min = 0, max = 1000, label = "chaîne" } = {}) {
    if (typeof value !== "string") throw Errors.validation(`${label} doit être une chaîne.`);
    const v = value.trim();
    if (v.length < min) throw Errors.validation(`${label} trop court (min ${min}).`);
    if (v.length > max) throw Errors.validation(`${label} trop long (max ${max}).`);
    return v;
  },
  int(value, { min, max, label = "entier" } = {}) {
    if (!isInt(value)) throw Errors.validation(`${label} doit être un entier.`);
    const n = toInt(value);
    if (min !== undefined && n < min) throw Errors.validation(`${label} < ${min}.`);
    if (max !== undefined && n > max) throw Errors.validation(`${label} > ${max}.`);
    return n;
  },
  enum(value, allowed, { label = "valeur" } = {}) {
    if (!allowed.includes(value)) throw Errors.validation(`${label} invalide: ${value}.`);
    return value;
  },
  email(value, { label = "email" } = {}) {
    if (typeof value !== "string" || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim())) {
      throw Errors.validation(`${label} invalide.`);
    }
    return value.trim().toLowerCase();
  },
  optional(fn, value) {
    if (value === null || value === undefined || value === "") return null;
    return fn(value);
  },
};

/**
 * Valide un objet selon un schéma { field: [validators...] }.
 * Lève AppError en cas d'échec.
 */
export function validateObject(obj, schema) {
  const errors = [];
  const out = {};
  for (const [field, rules] of Object.entries(schema)) {
    const raw = obj?.[field];
    let value = raw;
    let optional = false;
    const ruleList = Array.isArray(rules) ? rules : [rules];
    for (const r of ruleList) {
      if (r === "optional") { optional = true; continue; }
      if (optional && (raw === undefined || raw === null || raw === "")) { value = null; break; }
      try {
        if (typeof r === "function") value = r(value);
      } catch (e) {
        errors.push({ field, message: e?.message ?? "invalide" });
        value = undefined;
        break;
      }
    }
    if (value !== undefined) out[field] = value;
  }
  if (errors.length) throw Errors.validation("Validation failed", { errors });
  return out;
}
