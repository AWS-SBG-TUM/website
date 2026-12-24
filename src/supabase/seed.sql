-- Invented data for local development. Never put real people here.
insert into public.application_rounds (id, name, is_open) values
  ('00000000-0000-4000-8000-000000000001', 'Example round 1', false),
  ('00000000-0000-4000-8000-000000000002', 'Example round 2', true);

insert into public.applications
  (round_id, full_name, email, answers, status, privacy_accepted_at)
values
  (
    '00000000-0000-4000-8000-000000000001', 'Ada Example', 'ada@example.com',
    '{"studyProgram": "B.Sc. Informatics", "motivation": "I like organizing events."}',
    'accepted', now()
  ),
  (
    '00000000-0000-4000-8000-000000000002', 'Ben Example', 'ben@example.com',
    '{"studyProgram": "M.Sc. Robotics", "motivation": "I want to learn about AWS."}',
    'pending', now()
  );
