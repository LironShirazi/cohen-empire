import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdminBody, AdminHeader } from "@/components/admin/admin-header";
import { DistanceToggle } from "@/components/admin/distance-toggle";
import { JoinRequests } from "@/components/admin/join-requests";
import { RaceAdmins } from "@/components/admin/race-admins";
import { OwnerRaceTools } from "@/components/admin/owner-race-tools";
import { RaceControls } from "@/components/admin/race-controls";
import { Button } from "@/components/ui/button";
import {
  getAllProfiles,
  getApprovalQueue,
  getPendingRequests,
  getRace,
  getRaceAdminProfiles,
  getProfile,
  getRaceStations,
  getRaceTeams,
  getUser,
  isRaceAdmin,
  raceStatusLabel,
} from "@/lib/data";
import { StatLink } from "@/components/admin/section-link";
import { Icon, LiveDot } from "@/components/ui/icon";

export default async function RaceDashboardPage(
  props: PageProps<"/admin/[raceId]">,
) {
  const user = await getUser();
  if (!user) redirect("/");

  const { raceId } = await props.params;
  if (!(await isRaceAdmin(raceId))) notFound();

  const race = await getRace(raceId);
  if (!race) notFound();

  const [requests, approvals, teams, stations, admins, profiles, me] =
    await Promise.all([
      getPendingRequests(raceId),
      getApprovalQueue(raceId),
      getRaceTeams(raceId),
      getRaceStations(raceId),
      getRaceAdminProfiles(raceId),
      getAllProfiles(),
      getProfile(),
    ]);

  const participants = teams.reduce(
    (sum, team) => sum + (team.members?.length ?? 0),
    0,
  );

  return (
    <main className="flex flex-1 flex-col">
      <AdminHeader
        title={race.name}
        back="/admin"
        meta={
          race.is_test
            ? `בדיקה · ${raceStatusLabel[race.status]}`
            : raceStatusLabel[race.status]
        }
        status={race.status}
        size="wide"
      />

      {/* במחשב נייד (וכך המנהל התורן מכין את המירוץ) הלוח נפרס לשתי
          עמודות: מימין מה שמסתכלים עליו — הקוד, המספרים והניווט;
          משמאל מה שעושים — אישורים, מינויים והכפתורים הגדולים.
          בנייד זו נשארת עמודה אחת באותו סדר. */}
      <AdminBody size="wide" className="md:grid md:grid-cols-2 md:items-start">
        <div className="flex flex-col gap-3.5">
          {/* קוד המשחק על הדגל הצהוב (סקיצה 3a) — הוא מוכתב בקול
            לחדר מלא אנשים, ולכן הוא האלמנט הכי גדול במסך */}
          <div className="flag rounded-card px-4.5 py-4 text-center">
            <p className="text-[13px] font-extrabold text-ink opacity-70">
              קוד המשחק לשיתוף
            </p>
            <p
              dir="ltr"
              className="font-display text-[50px] leading-[1.1] tracking-[7px] text-ink"
            >
              {race.game_code}
            </p>
            <p className="mt-1 text-[13px] text-ink opacity-70">
              המשתתפים מזינים אותו במסך הכניסה
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <StatLink
              href={`/admin/${raceId}/teams#teams`}
              value={teams.length}
              label="קבוצות"
              hint="מעבר לרשימת הקבוצות"
            />
            <StatLink
              href={`/admin/${raceId}/teams#members`}
              value={participants}
              label="משתתפים"
              hint="מעבר להרכב הקבוצות"
            />
            <StatLink
              href={`/admin/${raceId}/stations#stations`}
              value={stations.length}
              label="תחנות"
              hint="מעבר לרשימת התחנות"
            />
            <StatLink
              href="#join-requests"
              value={requests.length}
              label="ממתינים לאישור"
              hint="גלילה לבקשות ההצטרפות"
              highlight={requests.length > 0}
            />
          </div>

          <Link href={`/admin/${raceId}/live`}>
            <Button size="lg" className="w-full">
              <LiveDot color="var(--ok)" className="size-3 ring-2 ring-white" pulse />
              מהלך המירוץ (Live)
              {approvals.length > 0 ? (
                <span className="rounded-full bg-white px-2 py-0.5 text-sm text-brand">
                  {approvals.length}
                </span>
              ) : null}
            </Button>
          </Link>

          <div className="flex gap-2.5">
            <Link href={`/admin/${raceId}/stations`} className="flex-1">
              <Button variant="navy" className="w-full">
                <Icon name="pin" size={22} />
                תחנות
              </Button>
            </Link>
            <Link href={`/admin/${raceId}/teams`} className="flex-1">
              <Button variant="navy" className="w-full">
                <Icon name="users" size={22} />
                קבוצות
              </Button>
            </Link>
          </div>

          <Link href={`/admin/${raceId}/chat`}>
            <Button variant="secondary" className="w-full">
              <Icon name="chat" size={22} />
              צ׳אט עם הקבוצות
            </Button>
          </Link>
        </div>

        <div className="flex flex-col gap-3.5">
          <div id="join-requests" className="section-anchor">
            <JoinRequests requests={requests} />
          </div>

          <DistanceToggle raceId={raceId} showDistance={race.show_distance} />

          <RaceAdmins raceId={raceId} admins={admins} candidates={profiles} />

          <RaceControls
            raceId={raceId}
            status={race.status}
            winnerDeclared={race.winner_declared_at !== null}
          />

          {/* חריגות מהזרימה — הוצאה מארכיון ומחיקה (0019). למנהל-על
              בלבד, ולכן גם המסך לא מרנדר אותן לאחרים */}
          {me?.is_owner ? (
            <OwnerRaceTools
              raceId={raceId}
              raceName={race.name}
              status={race.status}
            />
          ) : null}
        </div>
      </AdminBody>
    </main>
  );
}

