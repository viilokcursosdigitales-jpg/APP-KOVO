import { OrganizationsPanel } from '../components/OrgSwitcher';
import { PageHeader } from '../design-system/PageHeader';

export default function PanelPage() {
  return (
    <>
      <PageHeader title="Panel" subtitle="Todas las empresas a las que tienes acceso." />
      <OrganizationsPanel />
    </>
  );
}
