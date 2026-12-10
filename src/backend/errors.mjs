/**
 * B3.1 - Erreurs standardisées (techniques / métier)
 * Codes alignés avec docs/architecture/API_CIBLE_PROPOSITION.md
 */

export class AppError extends Error {
  constructor(code, message, status = 500, details = undefined) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.details = details;
  }

  toJSON() {
    const out = { code: this.code, message: this.message };
    if (this.details !== undefined) out.details = this.details;
    return out;
  }
}

export const Errors = {
  validation(message = "Validation failed", details) {
    return new AppError("VALIDATION_FAILED", message, 400, details);
  },
  unauthenticated(message = "Connexion requise.") {
    return new AppError("UNAUTHENTICATED", message, 401);
  },
  forbidden(message = "Accès interdit.") {
    return new AppError("FORBIDDEN", message, 403);
  },
  notFound(message = "Ressource introuvable.") {
    return new AppError("NOT_FOUND", message, 404);
  },
  conflict(message = "Conflit.", details) {
    return new AppError("CONFLICT", message, 409, details);
  },
  ruleViolation(rule, message, details) {
    return new AppError("RULE_VIOLATION", message ?? rule, 422, { rule, ...(details || {}) });
  },
  internal(message = "Erreur serveur.") {
    return new AppError("INTERNAL", message, 500);
  },
};

export function isAppError(err) {
  return err instanceof AppError;
}
