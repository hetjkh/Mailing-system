"use client";

import { useEffect, useState } from "react";
import { Plus, Shield, Trash2, Check, RefreshCw } from "lucide-react";
import { gateway } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type PermissionDef = { key: string; label: string };
type Role = {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  isSystem: boolean;
  createdAt: string;
};

export function RolesPanel({
  token,
  notify,
}: {
  token: string;
  notify: (msg: string) => void;
}) {
  const [permissionsCatalog, setPermissionsCatalog] = useState<PermissionDef[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [assignedRoleIds, setAssignedRoleIds] = useState<string[]>([]);
  const [effectivePerms, setEffectivePerms] = useState<string[]>([]);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newPerms, setNewPerms] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  async function loadAll() {
    if (!token) return;
    setLoading(true);
    try {
      const headers = { "x-panel-token": token };
      const [permsRes, rolesRes] = await Promise.all([
        gateway("/panel/permissions", { headers }),
        gateway("/panel/roles", { headers }),
      ]);
      const pList = ((permsRes.data as { permissions?: PermissionDef[] })?.permissions ?? []) as PermissionDef[];
      const rData = rolesRes.data as {
        roles?: Role[];
        assignedRoles?: Role[];
        permissions?: string[];
      };
      setPermissionsCatalog(pList);
      setRoles(rData?.roles ?? []);
      setAssignedRoleIds((rData?.assignedRoles ?? []).map((r) => r.id));
      setEffectivePerms(rData?.permissions ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function saveAssignedRoles() {
    setLoading(true);
    try {
      const res = await gateway("/panel/me/roles", {
        method: "PUT",
        headers: { "x-panel-token": token },
        body: { roleIds: assignedRoleIds },
      });
      if (res.status >= 200 && res.status < 300) {
        const data = res.data as { roles?: Role[]; permissions?: string[] };
        setAssignedRoleIds((data.roles ?? []).map((r) => r.id));
        setEffectivePerms(data.permissions ?? []);
        notify("Roles updated for your account");
      } else {
        notify("Could not update roles");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateRole() {
    if (!newName.trim() || newPerms.length === 0) return;
    setLoading(true);
    try {
      const res = await gateway("/panel/roles", {
        method: "POST",
        headers: { "x-panel-token": token },
        body: {
          name: newName.trim(),
          description: newDesc.trim(),
          permissions: newPerms,
        },
      });
      if (res.status >= 200 && res.status < 300) {
        setNewName("");
        setNewDesc("");
        setNewPerms([]);
        await loadAll();
        notify("Custom role created");
      } else {
        const err = (res.data as { error?: string })?.error ?? "Failed to create role";
        notify(err);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleDeleteRole(roleId: string) {
    setLoading(true);
    try {
      const res = await gateway(`/panel/roles/${roleId}`, {
        method: "DELETE",
        headers: { "x-panel-token": token },
      });
      if (res.status >= 200 && res.status < 300) {
        await loadAll();
        notify("Role deleted");
      } else {
        notify((res.data as { error?: string })?.error ?? "Could not delete role");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Shield className="h-4 w-4 text-sky-600" />
              Assigned Roles &amp; Effective Permissions
            </h2>
            <p className="text-xs text-slate-500">
              Select which roles are assigned to this account and save.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")} />
            Refresh
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {roles.map((role) => {
            const checked = assignedRoleIds.includes(role.id);
            return (
              <label
                key={role.id}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-lg border p-3.5 transition-colors",
                  checked
                    ? "border-sky-500 bg-sky-50/50 dark:bg-sky-950/20"
                    : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40",
                )}
              >
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 rounded border-slate-300"
                  checked={checked}
                  onChange={() =>
                    setAssignedRoleIds((prev) =>
                      prev.includes(role.id) ? prev.filter((id) => id !== role.id) : [...prev, role.id],
                    )
                  }
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">{role.name}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {role.isSystem ? "System" : "Custom"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">{role.description}</p>
                  <p className="mt-1 text-[11px] font-medium text-slate-400">
                    {role.permissions.length} permission{role.permissions.length === 1 ? "" : "s"}
                  </p>
                </div>
              </label>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button onClick={() => void saveAssignedRoles()} disabled={loading}>
            <Check className="mr-1.5 h-4 w-4" />
            Save assigned roles
          </Button>
        </div>

        <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Effective Permissions ({effectivePerms.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {effectivePerms.map((perm) => (
              <span
                key={perm}
                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {perm}
              </span>
            ))}
            {effectivePerms.length === 0 && (
              <span className="text-xs text-slate-400">No roles assigned yet.</span>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-1 flex items-center gap-2 text-base font-semibold">
          <Plus className="h-4 w-4 text-sky-600" />
          Create New Role
        </h2>
        <p className="mb-4 text-xs text-slate-500">
          Define a custom role with the exact permissions it should grant.
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Role name
            </label>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Support Analyst"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Description
            </label>
            <input
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Short description of this role"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="mt-4 mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Permissions ({newPerms.length} selected)
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setNewPerms(permissionsCatalog.map((p) => p.key))}
            >
              Select all
            </Button>
            <Button variant="outline" size="sm" onClick={() => setNewPerms([])}>
              Clear
            </Button>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {permissionsCatalog.map((perm) => {
            const checked = newPerms.includes(perm.key);
            return (
              <label
                key={perm.key}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40"
              >
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5"
                  checked={checked}
                  onChange={() =>
                    setNewPerms((prev) =>
                      prev.includes(perm.key) ? prev.filter((k) => k !== perm.key) : [...prev, perm.key],
                    )
                  }
                />
                <span>
                  <span className="font-mono font-medium">{perm.key}</span> — {perm.label}
                </span>
              </label>
            );
          })}
        </div>

        <Button
          className="mt-4"
          onClick={() => void handleCreateRole()}
          disabled={loading || !newName.trim() || newPerms.length === 0}
        >
          <Plus className="mr-1.5 h-4 w-4" />
          Create role
        </Button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 text-base font-semibold">All Roles ({roles.length})</h2>
        <div className="space-y-3">
          {roles.map((role) => (
            <div
              key={role.id}
              className="rounded-lg border border-slate-200 p-3.5 dark:border-slate-800"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">{role.name}</span>
                  <span className="font-mono text-[11px] text-slate-400">({role.id})</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {role.isSystem ? "System" : "Custom"}
                  </span>
                </div>
                {!role.isSystem && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleDeleteRole(role.id)}
                    disabled={loading}
                  >
                    <Trash2 className="mr-1 h-3.5 w-3.5" />
                    Delete
                  </Button>
                )}
              </div>
              {role.description && (
                <p className="mt-1 text-xs text-slate-500">{role.description}</p>
              )}
              <div className="mt-2 flex flex-wrap gap-1">
                {role.permissions.map((perm) => (
                  <span
                    key={perm}
                    className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {perm}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
