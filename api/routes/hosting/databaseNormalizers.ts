const RESERVED_DB_NAMES = new Set([
  "test",
  "postgres",
  "template0",
  "template1",
  "information_schema",
]);

const DB_NAME_PATTERN = /^[0-9a-z$_]+$/;

// Validates a user-supplied database name against Enhance's rules
// (lowercase alphanumerics / $ / _, and not a reserved name).
// Returns an error message string, or null when valid.
export function validateDatabaseName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Database name is required";
  if (!DB_NAME_PATTERN.test(trimmed)) {
    return "Database name may only contain lowercase letters, numbers, $ and _";
  }
  if (RESERVED_DB_NAMES.has(trimmed.toLowerCase())) {
    return `"${trimmed}" is a reserved database name`;
  }
  return null;
}

export function normalizeSqlDatabase(db: any) {
  return {
    id: db?.id ?? db?.dbId ?? null,
    name: String(db?.name ?? ""),
    size: typeof db?.size === "number" ? db.size : Number(db?.size ?? 0),
    createdAt: db?.createdAt ?? db?.created_at ?? null,
  };
}

export function normalizeMysqlUser(user: any) {
  return {
    username: String(user?.username ?? ""),
    dbId: user?.dbId ?? null,
    accessHosts: Array.isArray(user?.accessHosts) ? user.accessHosts : [],
    authPlugin: user?.authPlugin ?? null,
    // Passed through from Enhance unchanged. Per the spec (MySQLUser.grants), the key
    // is a TABLE name (the wildcard "*" grants for all tables), NOT a database name.
    // The value is the list of MySQL privileges granted on that table scope.
    grants: user?.grants ?? {},
    createdAt: user?.createdAt ?? user?.created_at ?? null,
    isEphemeral: Boolean(user?.isEphemeral ?? user?.is_ephemeral),
  };
}

export function normalizePostgresUser(user: any) {
  return {
    username: String(user?.username ?? ""),
    privs: Array.isArray(user?.privs) ? user.privs : [],
    createdAt: user?.createdAt ?? user?.created_at ?? null,
  };
}
