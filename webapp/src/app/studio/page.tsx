import StudioDashboard from './StudioDashboard';

// The shell must never contain viewer details or draft data.
export const dynamic = 'force-static';

export default function EditorialDashboardPage() {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <StudioDashboard />
    </div>
  );
}
