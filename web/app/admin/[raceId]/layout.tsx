import { TestRaceStrip } from "@/components/admin/test-race-strip";
import { getRace } from "@/lib/data";

export default async function RaceAdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ raceId: string }>;
}) {
  const { raceId } = await params;
  const race = await getRace(raceId);

  return (
    <>
      {race?.is_test ? <TestRaceStrip /> : null}
      {children}
    </>
  );
}
