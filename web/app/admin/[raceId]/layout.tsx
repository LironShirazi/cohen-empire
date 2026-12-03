import { ApprovalAlerts } from "@/components/admin/approval-alerts";
import { HashScroll } from "@/components/admin/section-link";
import { TestRaceStrip } from "@/components/admin/test-race-strip";
import { getRace, getRaceTeams } from "@/lib/data";

export default async function RaceAdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ raceId: string }>;
}) {
  const { raceId } = await params;
  const race = await getRace(raceId);
  const teams = race ? await getRaceTeams(raceId) : [];

  return (
    <>
      <HashScroll />
      {race?.is_test ? <TestRaceStrip /> : null}
      {race ? (
        <ApprovalAlerts
          raceId={raceId}
          teams={teams.map((team) => ({
            id: team.id,
            name: team.name,
            color: team.color,
          }))}
        />
      ) : null}
      {children}
    </>
  );
}
