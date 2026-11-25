import { AdminPage } from "@/features/admin/admin-console";
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <AdminPage section="tenant-requests" id={(await params).id}/>; }
