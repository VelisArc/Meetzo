import { getDB } from "./env.js";
import { nowIso } from "../shared/common.js";

/** Permanent erasure affects multiple tables, so ambiguous active scopes
 * conservatively preserve the account until staff resolve the hold. */
export function isAccountHeld(uid: string): boolean {
  const db = getDB().raw;
  const now = nowIso();
  const entity = db.prepare(`SELECT 1 FROM legal_hold_entities e JOIN legal_holds h ON h.id=e.hold_id
    WHERE h.status='active' AND (julianday(h.effective_from) IS NULL OR julianday(h.effective_from)<=julianday(?))
      AND (julianday(h.effective_until) IS NULL OR julianday(h.effective_until)>=julianday(?))
    AND (e.entity_type!='user' OR e.entity_id=?) LIMIT 1`).get(now, now, uid);
  if (entity) return true;
  const holds = db.prepare(`SELECT scope_json FROM legal_holds WHERE status='active'
    AND (julianday(effective_from) IS NULL OR julianday(effective_from)<=julianday(?))
    AND (julianday(effective_until) IS NULL OR julianday(effective_until)>=julianday(?))`)
    .all(now, now) as { scope_json: string }[];
  return holds.some(({ scope_json }) => {
    try {
      const scope: unknown = JSON.parse(scope_json);
      if (!scope || typeof scope !== "object" || Array.isArray(scope)) return true;
      if ((scope as { global?: unknown }).global) return true;
      const uids = (scope as { uids?: unknown }).uids;
      if (!Array.isArray(uids) || !uids.length || uids.some((value) => typeof value !== "string")) return true;
      return uids.includes(uid) || uids.includes("*");
    } catch { return true; }
  });
}

/** Erasure also removes shared conversations and couple spaces. Preserve them
 * when another participant is covered by an active hold. Match the selection
 * predicates used by the erasure statements so the check covers their scope. */
export function isAccountErasureHeld(uid: string): boolean {
  if (isAccountHeld(uid)) return true;
  const db = getDB().raw;
  const participants = db.prepare(`
    SELECT j.value AS uid FROM matches m,
      json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END) j
      WHERE j.type='text' AND EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END) member
        WHERE member.type='text' AND member.value=?)
    UNION
    SELECT j.value AS uid FROM group_matches g,
      json_each(CASE WHEN json_valid(g.member_uids_json) THEN g.member_uids_json ELSE '[]' END) j
      WHERE j.type='text' AND (g.initiator_uid=? OR EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(g.member_uids_json) THEN g.member_uids_json ELSE '[]' END) member
        WHERE member.type='text' AND member.value=?))
    UNION
    SELECT other.uid FROM couple_members other
      WHERE other.space_id IN (SELECT space_id FROM couple_members WHERE uid=?)
  `).all(uid, uid, uid, uid) as { uid: string }[];
  return participants.some((participant) => participant.uid !== uid && isAccountHeld(participant.uid));
}
