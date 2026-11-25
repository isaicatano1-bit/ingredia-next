"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/features/auth/context/auth-context";
import { apiRequest, ApiError, queryString } from "@/lib/api-client";

// API payloads differ by section; individual render branches narrow by route.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AdminData = Record<string, any>;
const panel = "rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900";
const button = "rounded-lg px-4 py-2 text-sm font-semibold";

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  if (isLoading) return <div className="grid min-h-screen place-items-center">Loading admin access…</div>;
  if (!user) return <div className="p-8">Sign in to continue.</div>;
  if (user.globalRole !== "PLATFORM_ADMIN") return <div className="grid min-h-screen place-items-center p-6"><div className={panel}><h1 className="text-xl font-bold">Access denied</h1><p className="mt-2 text-sm text-zinc-500">This area is restricted to platform administrators.</p><Link className="mt-4 inline-block text-emerald-600" href="/dashboard">Return to Ingredia</Link></div></div>;
  return <div className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100 md:flex">
    <aside className="w-full border-b border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900 md:min-h-screen md:w-64 md:border-b-0 md:border-r">
      <Link href="/admin" className="text-xl font-extrabold tracking-tight">Ingredia <span className="text-emerald-600">Admin</span></Link>
      <p className="mt-1 truncate text-xs text-zinc-500">{user.email}</p>
      <nav className="mt-6 grid grid-cols-2 gap-2 md:grid-cols-1">
        {[["/admin", "Overview"], ["/admin/users", "Users"], ["/admin/tenants", "Restaurants"], ["/admin/tenant-requests", "Creation requests"]].map(([href, title]) => <Link key={href} href={href} className="rounded-lg px-3 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800">{title}</Link>)}
      </nav>
      <Link href="/dashboard" className="mt-6 inline-block text-xs text-zinc-500 hover:text-emerald-600">← Back to workspace</Link>
    </aside>
    <main className="min-w-0 flex-1 p-5 md:p-9">{children}</main>
  </div>;
}

export function AdminPage({ section, id }: { section: "overview" | "users" | "tenants" | "tenant-requests"; id?: string }) {
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filterSearch, setFilterSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [reason, setReason] = useState("");
  const [decisionBusy, setDecisionBusy] = useState(false);
  const detail = Boolean(id);

  async function load() {
    setError("");
    try {
      const root = `/api/v1/admin/${section}`;
      const url = detail ? `${root}/${id}` : section === "overview" ? root : root + queryString({ page, limit: 20, search: search || undefined, status: status || undefined });
      setData((await apiRequest<{ data: AdminData }>(url)).data);
    } catch (e) { setError(e instanceof ApiError ? e.message : "Unable to load admin data."); }
  }
  useEffect(() => {
    let active = true;
    const root = `/api/v1/admin/${section}`;
    const url = id ? `${root}/${id}` : section === "overview" ? root : root + queryString({ page, limit: 20, search: filterSearch || undefined, status: status || undefined });
    apiRequest<{ data: AdminData }>(url).then((response) => { if (active) { setData(response.data); setError(""); } }).catch((e: unknown) => { if (active) setError(e instanceof ApiError ? e.message : "Unable to load admin data."); });
    return () => { active = false; };
  }, [section, id, page, status, filterSearch]);
  async function decide(action: "approve" | "reject") {
    if (!id) return;
    if (action === "approve" && !window.confirm("Approve this request and provision a restaurant workspace?")) return;
    if (action === "reject" && (!reason.trim() || !window.confirm("Reject this request? The reason will be saved."))) return;
    setDecisionBusy(true);
    try {
      await apiRequest(`/api/v1/admin/tenant-requests/${id}/${action}`, { method: "POST", body: JSON.stringify(action === "reject" ? { reason } : {}) });
      await load();
    } catch (e) { setError(e instanceof ApiError ? e.message : "Decision failed."); }
    finally { setDecisionBusy(false); }
  }

  if (error) return <div className={`${panel} border-red-200`}><h1 className="font-bold">Could not load this page</h1><p className="mt-2 text-sm text-red-700">{error}</p><button className={`${button} mt-4 bg-zinc-100`} onClick={() => void load()}>Retry</button></div>;
  if (!data) return <div className={`${panel} animate-pulse`}>Loading…</div>;
  if (section === "overview") return <><Header title="Platform overview" subtitle="Live global account and business metadata."/><div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Object.entries(data.metrics ?? {}).map(([key, value]) => <div key={key} className={panel}><p className="text-sm text-zinc-500">{label(key)}</p><p className="mt-2 text-3xl font-bold">{value as number}</p></div>)}</div><div className="mt-8 grid gap-5 xl:grid-cols-2"><DataTable title="Recent users" rows={data.recentUsers} columns={[["email", "Email"], ["createdAt", "Registered"]]} hrefBase="/admin/users"/><DataTable title="Recent restaurant requests" rows={data.recentRequests} columns={[["businessName", "Business"], ["status", "Status"]]} hrefBase="/admin/tenant-requests"/><DataTable title="Recently created tenants" rows={data.recentTenants} columns={[["name", "Restaurant"], ["createdAt", "Created"]]} hrefBase="/admin/tenants"/></div></>;

  if (detail && section === "tenant-requests") return <><Header title={data.businessName} subtitle={`Request ${data.id} · ${data.status}`}/><div className={`${panel} mt-6`}><h2 className="font-bold">Business details</h2><dl className="mt-4 grid gap-4 sm:grid-cols-2">{[["Applicant", data.applicant?.email], ["Business type", data.businessType], ["Legal name", data.legalName], ["Country", data.country], ["City", data.city], ["Address", data.address], ["Contact phone", data.contactPhone], ["Business email", data.businessEmail], ["Description", data.description], ["Submitted", data.createdAt], ["Reviewed by", data.reviewer?.email], ["Reviewed at", data.reviewedAt], ["Linked restaurant", data.tenant?.name], ["Provisioning", data.provisioningError ?? (data.status === "PROVISIONING" ? "Retry available" : "—")]].map(([k,v]) => <div key={k}><dt className="text-xs uppercase text-zinc-500">{k}</dt><dd className="mt-1 break-words text-sm">{v || "—"}</dd></div>)}</dl></div><div className={`${panel} mt-5`}><h2 className="font-bold">Request history</h2>{data.history?.length ? <div className="mt-3 space-y-2">{data.history.map((event: AdminData) => <p key={event.action + event.createdAt} className="text-sm">{event.action} · {event.actor.email} · {event.createdAt}</p>)}</div> : <p className="mt-2 text-sm text-zinc-500">No review actions recorded.</p>}</div>{data.status === "PENDING" || data.status === "PROVISIONING" ? <div className={`${panel} mt-5`}><h2 className="font-bold">Review request</h2><div className="mt-4 flex flex-col gap-3 sm:flex-row"><button onClick={() => void decide("approve")} disabled={decisionBusy} className={`${button} bg-emerald-600 text-white`}>{data.status === "PROVISIONING" ? "Retry provisioning" : "Approve and create restaurant"}</button><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Rejection reason (at least 10 characters)" className="min-w-64 flex-1 rounded-lg border bg-transparent px-3 text-sm"/><button onClick={() => void decide("reject")} disabled={decisionBusy || reason.trim().length < 10} className={`${button} bg-red-600 text-white disabled:opacity-40`}>Reject</button></div></div> : null}</>;

  if (detail && section === "users") return <><Header title={data.email} subtitle={`User ${data.id}`}/><div className={`${panel} mt-6`}><dl className="grid gap-4 sm:grid-cols-2"><Info label="Global role" value={data.globalRole}/><Info label="Email verified" value={data.emailVerifiedAt || "No"}/><Info label="Created" value={data.createdAt}/></dl></div><div className="mt-5 grid gap-5 xl:grid-cols-2"><div className={panel}><h2 className="font-bold">Restaurant memberships</h2><Rows rows={data.memberships?.map((m: AdminData) => ({ name: m.tenant.name, role: m.role, id: m.tenant.id }))}/></div><div className={panel}><h2 className="font-bold">Supplier memberships</h2><Rows rows={data.supplierMemberships?.map((m: AdminData) => ({ name: m.supplierProfile.name, role: m.role }))}/></div></div></>;
  if (detail && section === "tenants") return <><Header title={data.name} subtitle={`Tenant ${data.id}`}/><div className={`${panel} mt-6`}><Info label="Schema" value={data.schemaName}/><Info label="Created" value={data.createdAt}/><Info label="Provisioning" value={data.creationRequest?.provisioningError ?? data.creationRequest?.status ?? "Active"}/><h2 className="mt-5 font-bold">Members</h2><Rows rows={data.memberships?.map((m: AdminData) => ({ name: m.user.email, role: m.role }))}/></div></>;

  const rows = data.data ?? [];
  const columns = section === "users" ? [["email", "Email"], ["globalRole", "Global role"], ["createdAt", "Registered"], ["_count.memberships", "Restaurants"]] : section === "tenants" ? [["name", "Restaurant"], ["id", "Tenant ID"], ["schemaName", "Schema"], ["createdAt", "Created"]] : [["businessName", "Business"], ["applicant.email", "Applicant"], ["status", "Status"], ["createdAt", "Submitted"]];
  return <><Header title={section === "users" ? "User management" : section === "tenants" ? "Restaurants" : "Tenant creation requests"} subtitle={`${data.meta?.total ?? 0} records`}/><div className="mt-5 flex flex-wrap gap-3"><input value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (setPage(1), setFilterSearch(search))} placeholder="Search…" className="rounded-lg border bg-transparent px-3 py-2 text-sm"/><button onClick={() => { setPage(1); setFilterSearch(search); }} className={`${button} bg-zinc-200 dark:bg-zinc-800`}>Search</button>{section === "tenant-requests" && <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border bg-white px-3 py-2 text-sm text-zinc-900"><option value="">All statuses</option>{["PENDING", "PROVISIONING", "APPROVED", "REJECTED"].map((s) => <option key={s}>{s}</option>)}</select>}</div><div className={`${panel} mt-4 overflow-x-auto`}><table className="w-full text-left text-sm"><thead><tr>{columns.map(([, title]) => <th key={title} className="border-b px-3 py-3 text-xs uppercase text-zinc-500">{title}</th>)}</tr></thead><tbody>{rows.map((row: AdminData) => { const href = `/admin/${section}/${row.id}`; return <tr key={row.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50">{columns.map(([key]) => <td key={key} className="border-b border-zinc-100 px-3 py-3"><Link href={href}>{String(valueAt(row, key) ?? "—")}</Link></td>)}</tr>; })}</tbody></table>{rows.length === 0 && <p className="p-8 text-center text-sm text-zinc-500">No records found.</p>}</div><div className="mt-4 flex justify-end gap-2"><button disabled={page <= 1} onClick={() => setPage(page - 1)} className={`${button} bg-zinc-200 disabled:opacity-40 dark:bg-zinc-800`}>Previous</button><span className="py-2 text-sm">Page {page}</span><button disabled={page * (data.meta?.limit ?? 20) >= (data.meta?.total ?? 0)} onClick={() => setPage(page + 1)} className={`${button} bg-zinc-200 disabled:opacity-40 dark:bg-zinc-800`}>Next</button></div></>;
}

function Header({ title, subtitle }: { title: string; subtitle: string }) { return <header><h1 className="text-2xl font-extrabold tracking-tight">{title}</h1><p className="mt-1 text-sm text-zinc-500">{subtitle}</p></header>; }
function Info({ label: title, value }: { label: string; value?: unknown }) { return <div className="my-3"><p className="text-xs uppercase text-zinc-500">{title}</p><p className="mt-1 break-all text-sm">{String(value ?? "—")}</p></div>; }
function Rows({ rows }: { rows?: AdminData[] }) { return <div className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800">{rows?.map((r, i) => <div key={i} className="flex justify-between py-3 text-sm"><span>{r.name}</span><span className="text-zinc-500">{r.role}</span></div>)}{!rows?.length && <p className="py-4 text-sm text-zinc-500">No memberships.</p>}</div>; }
function DataTable({ title, rows, columns, hrefBase }: { title: string; rows?: AdminData[]; columns: string[][]; hrefBase: string }) { return <div className={panel}><h2 className="font-bold">{title}</h2><div className="mt-3 space-y-2">{rows?.map((r) => <Link key={r.id} href={`${hrefBase}/${r.id}`} className="flex justify-between gap-3 border-t py-2 text-sm"><span>{r[columns[0][0]]}</span><span className="text-zinc-500">{r[columns[1][0]]}</span></Link>)}{!rows?.length && <p className="text-sm text-zinc-500">No recent records.</p>}</div></div>; }
function label(key: string) { return ({ totalUsers: "Registered users", activeTenants: "Active restaurants", pendingRequests: "Pending requests", approvedRequests: "Approved requests", rejectedRequests: "Rejected requests", supplierBusinesses: "Supplier businesses" } as Record<string,string>)[key] ?? key; }
function valueAt(row: AdminData, path: string) { return path.split(".").reduce((v, k) => v?.[k], row); }
