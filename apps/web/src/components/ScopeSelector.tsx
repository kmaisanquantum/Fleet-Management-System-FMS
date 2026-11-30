import { useEffect, useState } from "react";
import { getScopeClientId, setScopeClientId } from "../api/client";
import { globalApi, type ScopeClient } from "../api/global";
import { useAuth } from "../context/AuthContext";

export default function ScopeSelector() {
  const { user } = useAuth();
  const [clients, setClients] = useState<ScopeClient[]>([]);
  const [canSelectAll, setCanSelectAll] = useState(false);
  const [selected, setSelected] = useState<string>(() => getScopeClientId() ?? "");

  useEffect(() => {
    if (!user) return;
    globalApi
      .scopeOptions()
      .then((res) => {
        setClients(res.data.clients);
        setCanSelectAll(res.data.canSelectAll);
        if (selected && !res.data.clients.some((client) => client.id === selected)) {
          setScopeClientId(null);
          setSelected("");
        }
      })
      .catch(() => setClients([]));
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (clients.length === 0) return null;

  if (clients.length === 1) {
    return (
      <span
        className="hidden max-w-[14rem] truncate rounded border border-base-700 bg-base-900 px-2 py-1.5 text-[10px] text-ink-400 md:inline-block"
        title={`Client scope: ${clients[0].name}`}
      >
        <span className="text-ink-500">Scope:</span> {clients[0].name}
      </span>
    );
  }

  const selectedName = clients.find((client) => client.id === selected)?.name ?? "All clients";

  return (
    <label className="hidden items-center gap-1.5 md:flex" title="Global client scope">
      <span className="text-[10px] uppercase tracking-wide text-ink-500">Scope</span>
      <select
        value={selected}
        onChange={(event) => {
          const value = event.target.value;
          setSelected(value);
          setScopeClientId(value || null);
          window.location.reload();
        }}
        className="max-w-[12rem] rounded border border-base-700 bg-base-900 px-2 py-1.5 text-[10px] text-ink-300 outline-none focus:border-amber-400"
        aria-label={`Global client scope: ${selectedName}`}
      >
        {canSelectAll && <option value="">All clients</option>}
        {clients.map((client) => (
          <option key={client.id} value={client.id}>
            {client.name}
          </option>
        ))}
      </select>
    </label>
  );
}
