import { AdminPage } from "@/features/admin/admin-console";
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <AdminPage section="tenants" id={(await params).id}/>; }
