import { useParams } from 'react-router-dom';
import PlaceholderPage from './PlaceholderPage';

const NETWORK_TYPES: Record<string, { title: string; description: string }> = {
  mikrotik: { title: 'Mikrotik', description: 'Manage Mikrotik router configurations and settings.' },
  olt: { title: 'OLT', description: 'Manage OLT (Optical Line Terminal) devices and configurations.' },
  monitoring: { title: 'Monitoring', description: 'View network monitoring and analytics.' },
};

export default function NetworkPage() {
  const { type = 'mikrotik' } = useParams<{ type: string }>();
  const networkType = NETWORK_TYPES[type] || NETWORK_TYPES.mikrotik;

  return <PlaceholderPage title={networkType.title} description={networkType.description} />;
}
