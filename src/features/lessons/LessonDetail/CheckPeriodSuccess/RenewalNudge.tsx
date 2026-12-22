import type { DanceLevels } from "@/domains/qualification";
import BuyCardDrawer from "../BuyCardDrawer";
import { renewalNote, type RenewalCandidate } from "./periodSummary";
import { AvatarImg } from "@/components/StudentAvatar";

/** 「該續卡了」：這堂把卡用完、或只剩 1 堂的人——趁人還在教室，當場就能賣他一張。 */
const RenewalNudge = ({
  candidates,
  danceLevelsOf,
}: {
  candidates: RenewalCandidate[];
  /** 買複習卡要看資格；名冊上查得到就帶。 */
  danceLevelsOf: (studentId: number) => DanceLevels | undefined;
}) => {
  if (candidates.length === 0) return null;
  return (
    <section aria-labelledby="renewal-nudge-heading">
      <h2 id="renewal-nudge-heading" className="text-[17px] font-semibold text-ink">
        該續卡了
      </h2>
      <ul className="mt-1 flex flex-col">
        {candidates.map((candidate) => (
          <li key={candidate.studentId} className="flex min-h-13 items-center gap-3 border-b border-line py-2">
            <AvatarImg src={candidate.studentAvatarUrl} alt="" className="size-9 shrink-0 rounded-full object-cover" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-ink">{candidate.studentName}</p>
              <p className="truncate text-[13px] text-ink-2">{renewalNote(candidate)}</p>
            </div>
            <BuyCardDrawer
              student={{
                id: candidate.studentId,
                name: candidate.studentName,
                danceLevels: danceLevelsOf(candidate.studentId),
              }}
              trigger={(open) => (
                <button
                  type="button"
                  onClick={open}
                  className="min-h-11 shrink-0 cursor-pointer rounded-xl bg-primary-100 px-3.5 text-sm font-semibold text-primary-900 outline-none hover:bg-primary-200 focus-visible:ring-[3px] focus-visible:ring-primary-300"
                >
                  賣卡
                </button>
              )}
            />
          </li>
        ))}
      </ul>
    </section>
  );
};

export default RenewalNudge;
