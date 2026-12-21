// Matriz de permissões do front-end, espelhando a matriz RBAC oficial do gateway (Grupo 5):
// services/auth-gateway/src/rbac.js. O gateway é quem de fato bloqueia (401/403);
// aqui só escondemos ou desabilitamos o que o perfil não conseguiria usar.
//
// A matriz confirmada mantém MANAGER no MES/relatórios e restringe telemetria
// a OPERATOR, ENGINEER e ADMIN. Mudanças futuras devem ser alinhadas na Sprint 4.

export const PERMISSIONS = {
  // GET /api/v1/telemetry/* e acesso às telas de telemetria
  telemetryRead: ["OPERATOR", "ENGINEER", "ADMIN"],
  // Comandos START/STOP/RESET/EMERGENCY_STOP (matriz G5: POST /telemetry/commands)
  plantCommand: ["OPERATOR", "ADMIN"],
  // POST /api/v1/mes/orders e PATCH /orders/{id}
  mesOrderWrite: ["MANAGER", "ADMIN"],
  // PATCH /api/v1/mes/pieces/{qr}/inspect e /expedite
  mesPieceWrite: ["ENGINEER", "ADMIN"],
  // POST /api/v1/mes/orders/{id}/pieces
  mesPieceProcess: ["ENGINEER", "MANAGER", "ADMIN"],
  // GET /api/v1/mes/*
  mesRead: ["MANAGER", "ADMIN"],
};

export function normalizeRole(role) {
  return String(role || "").toUpperCase();
}

export function can(role, permission) {
  return (PERMISSIONS[permission] || []).includes(normalizeRole(role));
}
