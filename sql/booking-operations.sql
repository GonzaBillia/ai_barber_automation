-- Operational claims and idempotency only. Never a source of availability.
BEGIN;
CREATE SCHEMA IF NOT EXISTS barberia_booking;
CREATE TABLE IF NOT EXISTS barberia_booking.attempts (
  request_key text PRIMARY KEY,
  business_id text NOT NULL,
  professional_id text NOT NULL,
  fingerprint text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  event_id text NOT NULL UNIQUE,
  owner_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('claimed', 'creating', 'confirmed', 'review', 'aborted')),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS attempts_guard ON barberia_booking.attempts(business_id, professional_id, starts_at, ends_at) WHERE state <> 'aborted';

CREATE OR REPLACE FUNCTION barberia_booking.claim(p jsonb, owner text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, barberia_booking AS $$
DECLARE r barberia_booking.attempts; fingerprint text; b text; s timestamptz; e timestamptz;
BEGIN
  b := p->'event'->>'businessId'; s := (p->'slot'->>'start')::timestamptz; e := (p->'slot'->>'end')::timestamptz;
  IF b IS NULL OR b = '' OR owner IS NULL OR owner = '' OR p->>'key' IS NULL OR p->>'key' = '' OR p->>'identity' IS NULL
      OR s IS NULL OR e IS NULL OR e <= s OR p->>'calendarRef' IS NULL OR p->>'calendarRef' = ''
      OR p->'slot'->>'professionalId' IS NULL OR p->'slot'->>'professionalId' = '' OR p->>'lead' IS NULL OR (p->>'lead')::int < 0 THEN
    RAISE EXCEPTION 'Invalid operational claim';
  END IF;
  fingerprint := md5(jsonb_build_array(p->>'identity', p->>'calendarRef')::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(b, 0));
  SELECT * INTO r FROM barberia_booking.attempts WHERE request_key = p->>'key';
  IF FOUND THEN
    IF r.fingerprint <> fingerprint THEN RETURN jsonb_build_object('decision','stop','result',jsonb_build_object('status','rejected','code','request_id_conflict')); END IF;
    IF r.state = 'aborted' THEN RETURN jsonb_build_object('decision','stop','result',r.result); END IF;
    RETURN jsonb_build_object('decision','recover','eventId',r.event_id,'state',r.state);
  END IF;
  IF s <= clock_timestamp() OR s < clock_timestamp() + make_interval(mins => (p->>'lead')::int) THEN
    RETURN jsonb_build_object('decision','stop','result',jsonb_build_object('status','rejected','code','minimum_notice'));
  END IF;
  IF EXISTS(SELECT 1 FROM barberia_booking.attempts WHERE business_id=b AND professional_id=p->'slot'->>'professionalId'
    AND state <> 'aborted' AND starts_at < e AND ends_at > s) THEN
    RETURN jsonb_build_object('decision','stop','result',jsonb_build_object('status','pending','code','slot_claimed'));
  END IF;
  INSERT INTO barberia_booking.attempts(request_key,business_id,professional_id,fingerprint,starts_at,ends_at,event_id,owner_id,state)
    VALUES(p->>'key',b,p->'slot'->>'professionalId',fingerprint,s,e,'b'||replace(gen_random_uuid()::text,'-',''),owner,'claimed') RETURNING * INTO r;
  RETURN jsonb_build_object('decision','new','eventId',r.event_id,'state',r.state);
END $$;

-- Durable write intent is committed BEFORE the HTTP request. Never re-arm it.
CREATE OR REPLACE FUNCTION barberia_booking.arm(k text, owner text, lead int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, barberia_booking AS $$
DECLARE r barberia_booking.attempts;
BEGIN
  IF lead IS NULL OR lead < 0 THEN RAISE EXCEPTION 'Invalid notice'; END IF;
  UPDATE barberia_booking.attempts SET state='creating', updated_at=clock_timestamp()
    WHERE request_key=k AND owner_id=owner AND state='claimed'
      AND starts_at > clock_timestamp() AND starts_at >= clock_timestamp()+make_interval(mins=>lead)
    RETURNING * INTO r;
  IF FOUND THEN RETURN jsonb_build_object('granted',true); END IF;
  RETURN jsonb_build_object('granted',false,'result',jsonb_build_object('status','pending','code','write_not_armed'));
END $$;

-- Only a pre-write attempt owned by this execution may be released.
CREATE OR REPLACE FUNCTION barberia_booking.abort(k text, owner text, outcome jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, barberia_booking AS $$
BEGIN
  IF outcome->>'status' IS NULL OR outcome->>'status' NOT IN ('unavailable','unverifiable','rejected') THEN RAISE EXCEPTION 'Invalid abort outcome'; END IF;
  UPDATE barberia_booking.attempts SET state='aborted', result=outcome, updated_at=clock_timestamp()
    WHERE request_key=k AND owner_id=owner AND state='claimed';
  IF FOUND THEN RETURN outcome; END IF;
  RETURN jsonb_build_object('status','pending','code','attempt_not_released');
END $$;

-- A missing event NEVER releases a creating/uncertain claim.
CREATE OR REPLACE FUNCTION barberia_booking.finish(k text, event_ref text, outcome jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, barberia_booking AS $$
BEGIN
  IF outcome->>'status' IS NULL OR outcome->>'status' NOT IN ('confirmed','pending','conflict') THEN RAISE EXCEPTION 'Invalid reconciliation'; END IF;
  IF outcome->>'status'='confirmed' AND outcome->'event'->>'id' IS DISTINCT FROM event_ref THEN RAISE EXCEPTION 'Event identity mismatch'; END IF;
  UPDATE barberia_booking.attempts SET state=CASE WHEN outcome->>'status'='confirmed' THEN 'confirmed' ELSE 'review' END,
      result=outcome, updated_at=clock_timestamp()
    WHERE request_key=k AND event_id=event_ref AND state IN ('creating','confirmed','review');
  IF FOUND THEN RETURN outcome; END IF;
  RETURN jsonb_build_object('status','pending','code','attempt_not_finalized');
END $$;

REVOKE ALL ON SCHEMA barberia_booking FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA barberia_booking FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA barberia_booking FROM PUBLIC;
COMMIT;
