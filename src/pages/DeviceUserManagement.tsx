import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/lib/supabase";
import { Download, Loader2, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

interface DeviceRecord {
  id: number;
  serial_no: string;
  location: string | null;
}

interface DeviceUser {
  pin: string;
  name: string;
  pri: string;
  passwd: string;
  card: string;
  grp: string;
  tz: string;
  verify: string;
  viceCard: string;
}

interface BackupRow {
  id: number;
  command_id: number;
  device_serial: string;
  backup_type: "USERINFO" | "FINGERTMP" | "FACE";
  payload: string;
  created_at: string;
}

type BackupDownloadRow = BackupRow;

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

interface CommandStatus {
  id: number;
  status: string;
  command_type: string;
}

const EMPTY_USER: DeviceUser = {
  pin: "",
  name: "",
  pri: "0",
  passwd: "",
  card: "",
  grp: "1",
  tz: "0000000100000000",
  verify: "0",
  viceCard: "",
};

function parseUserInfo(payload: string): DeviceUser[] {
  const users: DeviceUser[] = [];
  const seen = new Set<string>();

  const records = payload
    .split(/\r?\n/)
    .flatMap((line) => line.split(/\s+(?=USER\s+PIN=)/))
    .map((line) => line.replace(/^USER\s+/, "").trim())
    .filter(Boolean);

  for (const line of records) {
    const params: Record<string, string> = {};
    for (const part of line.split("\t")) {
      const equals = part.indexOf("=");
      if (equals > 0) {
        params[part.slice(0, equals).trim()] = part.slice(equals + 1).trim();
      }
    }

    const pin = params.PIN || params.Pin || params.pin;
    if (!pin || seen.has(pin)) continue;
    seen.add(pin);
    users.push({
      pin,
      name: params.Name || params.name || "",
      pri: params.Pri || params.PRI || "0",
      passwd: params.Passwd || "",
      card: params.Card || "",
      grp: params.Grp || params.Group || "1",
      tz: params.TZ || params.Tz || "0000000100000000",
      verify: params.Verify || "0",
      viceCard: params.ViceCard || params.Vicecard || "",
    });
  }

  return users.sort((a, b) => a.pin.localeCompare(b.pin, undefined, { numeric: true }));
}

function escapeDownloadValue(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function DeviceUserManagement() {
  const { userData } = useAuth();
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [selectedDevice, setSelectedDevice] = useState("");
  const [users, setUsers] = useState<DeviceUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editingUser, setEditingUser] = useState<DeviceUser | null>(null);
  const [editForm, setEditForm] = useState<DeviceUser>(EMPTY_USER);
  const [deleteTarget, setDeleteTarget] = useState<DeviceUser | null>(null);
  const [deleteFromAll, setDeleteFromAll] = useState(false);
  const [activeCommand, setActiveCommand] = useState<CommandStatus | null>(null);

  const canManage = userData?.role === "admin";

  const selectedDeviceLabel = useMemo(
    () => devices.find((device) => device.serial_no === selectedDevice)?.location || selectedDevice,
    [devices, selectedDevice],
  );

  const fetchDevices = useCallback(async () => {
    const { data, error } = await supabase
      .from("devices")
      .select("id, serial_no, location")
      .order("serial_no");
    if (error) throw error;
    setDevices(data || []);
    if (!selectedDevice && data?.length) setSelectedDevice(data[0].serial_no);
  }, [selectedDevice]);

  const fetchLatestBackups = useCallback(async (serial: string) => {
    if (!serial) return;
    const { data, error } = await supabase
      .from("device_data_backups")
      .select("id, command_id, device_serial, backup_type, payload, created_at")
      .eq("device_serial", serial)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;

    const rows = (data || []) as BackupRow[];
    const latestUserInfo = rows.find((row) => row.backup_type === "USERINFO");
    setUsers(latestUserInfo ? parseUserInfo(latestUserInfo.payload) : []);
  }, []);

  useEffect(() => {
    setLoading(true);
    fetchDevices().catch((error) => toast.error(error.message)).finally(() => setLoading(false));
  }, [fetchDevices]);

  useEffect(() => {
    if (!selectedDevice) return;
    setLoading(true);
    fetchLatestBackups(selectedDevice)
      .catch((error) => toast.error(error.message))
      .finally(() => setLoading(false));
  }, [selectedDevice, fetchLatestBackups]);

  useEffect(() => {
    if (!selectedDevice) return;

    const channel = supabase
      .channel(`device-backups:${selectedDevice}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "device_data_backups",
          filter: `device_serial=eq.${selectedDevice}`,
        },
        () => {
          void fetchLatestBackups(selectedDevice);
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [selectedDevice, fetchLatestBackups]);

  async function queueCommand(serial: string, command: string, commandType: string) {
    const { data, error } = await supabase
      .from("device_commands")
      .insert({
        device_serial: serial,
        command,
        command_type: commandType,
        employee_id: null,
        status: "pending",
      })
      .select("id")
      .single();
    if (error) throw error;
    return data.id as number;
  }

  async function refreshUsers() {
    if (!selectedDevice) return;
    setBusy(true);
    try {
      const commandId = await queueCommand(selectedDevice, "DATA QUERY USERINFO", "DEVICE_BACKUP_USERINFO");
      setActiveCommand({ id: commandId, status: "pending", command_type: "DEVICE_BACKUP_USERINFO" });
      toast.success("User download queued.");

      const deadline = Date.now() + 120000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const { data, error } = await supabase
          .from("device_commands")
          .select("id, status, command_type")
          .eq("id", commandId)
          .single();
        if (error) throw error;
        setActiveCommand(data as CommandStatus);

        if (data.status === "acknowledged") {
          const backupDeadline = Date.now() + 60000;
          while (Date.now() < backupDeadline) {
            const { data: backup, error: backupError } = await supabase
              .from("device_data_backups")
              .select("id")
              .eq("command_id", commandId)
              .maybeSingle();
            if (backupError) throw backupError;
            if (backup) {
              await fetchLatestBackups(selectedDevice);
              toast.success("Device user data downloaded.");
              setBusy(false);
              setActiveCommand(null);
              return;
            }
            await new Promise((resolve) => setTimeout(resolve, 3000));
          }
          throw new Error("The command was acknowledged, but no USERINFO data was received.");
        }
        if (data.status === "error") {
          throw new Error("The device returned an error for the user download.");
        }
      }
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Failed to queue device download."));
    } finally {
      setBusy(false);
      setActiveCommand(null);
    }
  }

  async function downloadFullBackup() {
    if (!selectedDevice) return;
    setBusy(true);
    try {
      const commandIds = await Promise.all([
        queueCommand(selectedDevice, "DATA QUERY USERINFO", "DEVICE_BACKUP_USERINFO"),
        queueCommand(selectedDevice, "DATA QUERY FINGERTMP", "DEVICE_BACKUP_FINGERTMP"),
        queueCommand(selectedDevice, "DATA QUERY FACE", "DEVICE_BACKUP_FACE"),
      ]);

      toast.info("Backup commands queued. Waiting for the device to return its data...");
      const deadline = Date.now() + 120000;
      let completed = false;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const { data, error } = await supabase
          .from("device_commands")
          .select("id, status")
          .in("id", commandIds);
        if (error) throw error;
        if (data?.every((command) => command.status === "acknowledged" || command.status === "error")) {
          completed = true;
          break;
        }

      }
      if (!completed) throw new Error("The device did not acknowledge all backup commands within two minutes.");

      const rowsDeadline = Date.now() + 60000;
      let rows: BackupDownloadRow[] = [];
      while (Date.now() < rowsDeadline) {
        const { data: backupRows, error: backupError } = await supabase
          .from("device_data_backups")
          .select("id, command_id, device_serial, backup_type, payload, created_at")
          .in("command_id", commandIds);
        if (backupError) throw backupError;
        rows = backupRows || [];
        if (rows.length === commandIds.length) break;
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
      if (rows.length !== commandIds.length) {
        throw new Error("Not all device backup sections were received. Please retry.");
      }

      const backup = {
        generatedAt: new Date().toISOString(),
        deviceSerial: selectedDevice,
        userInfo: rows.find((row) => row.backup_type === "USERINFO")?.payload || "",
        fingerTemplates: rows.find((row) => row.backup_type === "FINGERTMP")?.payload || "",
        faceTemplates: rows.find((row) => row.backup_type === "FACE")?.payload || "",
      };
      downloadFile(
        `device-backup-${selectedDevice}-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(backup, null, 2),
        "application/json",
      );
      toast.success("Device backup downloaded.");
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Failed to download the device backup."));
    } finally {
      setBusy(false);
    }
  }

  async function downloadLastCommandLog() {
    if (!selectedDevice) return;
    setBusy(true);
    try {
      const { data, error } = await supabase
        .from("device_commands")
        .select("id, device_serial, command, command_type, status, created_at, sent_at, acknowledged_at")
        .eq("device_serial", selectedDevice)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("No device command log is available.");

      const content = [
        `Device: ${data.device_serial}`,
        `Command ID: ${data.id}`,
        `Command Type: ${data.command_type}`,
        `Status: ${data.status}`,
        `Created: ${data.created_at}`,
        `Sent: ${data.sent_at || "—"}`,
        `Acknowledged: ${data.acknowledged_at || "—"}`,
        "",
        "Command / Worker Log:",
        data.command || "",
      ].join("\n");
      downloadFile(
        `device-command-log-${selectedDevice}-${new Date().toISOString().slice(0, 10)}.txt`,
        content,
        "text/plain",
      );
      toast.success("Latest device command log downloaded.");
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Failed to download the latest device log."));
    } finally {
      setBusy(false);
    }
  }

  function openEdit(user: DeviceUser) {
    setEditingUser(user);
    setEditForm({ ...user });
  }

  async function saveEdit() {
    if (!editingUser || !selectedDevice) return;
    setBusy(true);
    try {
      const command = [
        `DATA UPDATE USERINFO PIN=${editingUser.pin}`,
        `Name=${editForm.name.replace(/\t/g, " ").slice(0, 24)}`,
        `Pri=${editForm.pri}`,
        `Passwd=${editForm.passwd}`,
        `Card=${editForm.card}`,
        `Grp=${editForm.grp}`,
        `TZ=${editForm.tz}`,
        `Verify=${editForm.verify}`,
        `ViceCard=${editForm.viceCard}`,
      ].join("\t");
      await queueCommand(selectedDevice, command, "UPDATE_DEVICE_USER");
      toast.success(`Edit queued for device ${selectedDevice}. Employee ID/PIN was not changed.`);
      setEditingUser(null);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Failed to queue the edit."));
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const targets = deleteFromAll ? devices.map((device) => device.serial_no) : [selectedDevice];
      await Promise.all(targets.map((serial) =>
        queueCommand(serial, `DATA DELETE USERINFO PIN=${deleteTarget.pin}`, "DELETE_DEVICE_USER"),
      ));
      toast.success(`Deletion queued for ${targets.length} device(s).`);
      setDeleteTarget(null);
      setDeleteFromAll(false);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Failed to queue deletion."));
    } finally {
      setBusy(false);
    }
  }

  function exportCurrentUserInfo() {
    const lines = [
      ["PIN", "Name", "Privilege", "Card", "Group", "TZ", "Verify"].map(escapeDownloadValue).join(","),
      ...users.map((user) =>
        [user.pin, user.name, user.pri, user.card, user.grp, user.tz, user.verify]
          .map(escapeDownloadValue)
          .join(","),
      ),
    ];
    downloadFile(`device-users-${selectedDevice}-${new Date().toISOString().slice(0, 10)}.csv`, lines.join("\r\n"), "text/csv");
  }

  if (!canManage) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      {activeCommand && (
        <div className="flex items-center gap-2 border-b border-sky-100 bg-sky-50 px-4 py-2 text-xs text-sky-800">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Device command #{activeCommand.id} is {activeCommand.status}. Waiting for device data...
        </div>
      )}
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Device User Management</h2>
          <p className="text-xs text-slate-500">View, edit and delete device records only. Supabase employee records are not changed.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={selectedDevice}
            onChange={(event) => setSelectedDevice(event.target.value)}
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          >
            {devices.map((device) => (
              <option key={device.id} value={device.serial_no}>
                {device.serial_no}{device.location ? ` - ${device.location}` : ""}
              </option>
            ))}
          </select>
          <Button type="button" variant="outline" onClick={() => void refreshUsers()} disabled={busy || !selectedDevice}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Download Users
          </Button>
          <Button type="button" variant="outline" onClick={() => void downloadFullBackup()} disabled={busy || !selectedDevice}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            Download Full Backup
          </Button>
          <Button type="button" variant="outline" onClick={() => void downloadLastCommandLog()} disabled={busy || !selectedDevice}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            Download Last Log
          </Button>
        </div>
      </div>

      <div className="p-4">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading device data...
          </div>
        ) : users.length === 0 ? (
          <div className="py-16 text-center">
            <p className="text-sm text-slate-600">No downloaded user data is available for this device.</p>
            <p className="mt-1 text-xs text-slate-400">Use Download Users to request the machine user list.</p>
          </div>
        ) : (
          <>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs text-slate-500">{users.length} device record(s) for {selectedDeviceLabel}</span>
              <Button type="button" variant="outline" size="sm" onClick={exportCurrentUserInfo}>
                <Download className="mr-2 h-3.5 w-3.5" /> Export CSV
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Employee ID (read-only)</th>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Privilege</th>
                    <th className="px-3 py-2">Group</th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((user) => (
                    <tr key={user.pin} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono text-xs">{user.pin}</td>
                      <td className="px-3 py-2">{user.name || "—"}</td>
                      <td className="px-3 py-2">{user.pri}</td>
                      <td className="px-3 py-2">{user.grp}</td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-1">
                          <Button type="button" variant="ghost" size="sm" onClick={() => openEdit(user)}>
                            <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
                          </Button>
                          <Button type="button" variant="ghost" size="sm" className="text-red-600" onClick={() => setDeleteTarget(user)}>
                            <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <Dialog open={Boolean(editingUser)} onOpenChange={(open) => !open && setEditingUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Device Record</DialogTitle>
            <DialogDescription>
              Employee ID/PIN <span className="font-mono">{editingUser?.pin}</span> is read-only and cannot be changed.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">Name<input className="mt-1 w-full rounded-lg border p-2" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} /></label>
            <label className="text-sm">Privilege<input className="mt-1 w-full rounded-lg border p-2" value={editForm.pri} onChange={(e) => setEditForm({ ...editForm, pri: e.target.value })} /></label>
            <label className="text-sm">Password<input className="mt-1 w-full rounded-lg border p-2" value={editForm.passwd} onChange={(e) => setEditForm({ ...editForm, passwd: e.target.value })} /></label>
            <label className="text-sm">Card<input className="mt-1 w-full rounded-lg border p-2" value={editForm.card} onChange={(e) => setEditForm({ ...editForm, card: e.target.value })} /></label>
            <label className="text-sm">Group<input className="mt-1 w-full rounded-lg border p-2" value={editForm.grp} onChange={(e) => setEditForm({ ...editForm, grp: e.target.value })} /></label>
            <label className="text-sm">TZ<input className="mt-1 w-full rounded-lg border p-2" value={editForm.tz} onChange={(e) => setEditForm({ ...editForm, tz: e.target.value })} /></label>
            <label className="text-sm">Verify<input className="mt-1 w-full rounded-lg border p-2" value={editForm.verify} onChange={(e) => setEditForm({ ...editForm, verify: e.target.value })} /></label>
            <label className="text-sm">Vice Card<input className="mt-1 w-full rounded-lg border p-2" value={editForm.viceCard} onChange={(e) => setEditForm({ ...editForm, viceCard: e.target.value })} /></label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditingUser(null)}>Cancel</Button>
            <Button type="button" onClick={() => void saveEdit()} disabled={busy}>Queue Edit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Device Record</DialogTitle>
            <DialogDescription>
              This queues deletion for employee ID/PIN <span className="font-mono">{deleteTarget?.pin}</span>. Supabase employee data will not be changed.
            </DialogDescription>
          </DialogHeader>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={deleteFromAll} onChange={(event) => setDeleteFromAll(event.target.checked)} />
            Delete from all registered punching devices
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button type="button" variant="destructive" onClick={() => void confirmDelete()} disabled={busy}>
              Queue Deletion
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
