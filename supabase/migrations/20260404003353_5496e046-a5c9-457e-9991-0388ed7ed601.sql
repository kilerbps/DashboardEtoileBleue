ALTER TABLE public.dispatches DROP CONSTRAINT IF EXISTS dispatches_status_check;

ALTER TABLE public.dispatches ADD CONSTRAINT dispatches_status_check 
CHECK (status IN (
  'dispatched', 'en_route', 'on_scene', 
  'en_route_hospital', 'arrived_hospital', 
  'mission_end', 'completed', 'cancelled'
));