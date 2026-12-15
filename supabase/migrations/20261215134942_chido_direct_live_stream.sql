-- Direct live streaming: only the authenticated session owner can publish.
-- Explicitly shared QR guests retain the existing session-bound, expiring access.
alter policy live_scenes_update_host on public.live_session_scenes
 using (private.chido_live_host(session_id)) with check (private.chido_live_host(session_id));
alter policy live_cameras_update_host on public.live_session_cameras
 using (private.chido_live_host(session_id)) with check (private.chido_live_host(session_id));
alter policy live_scenes_read_guest on public.live_session_scenes using (private.chido_guest_session_active(session_id));
alter policy live_cameras_read_guest on public.live_session_cameras using (private.chido_guest_session_active(session_id));
