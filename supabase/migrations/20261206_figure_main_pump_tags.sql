begin;

update public.manual_figures
set keywords = array(select k from unnest(keywords) k where k not in ('main pump', 'pompa utama', 'pompa hidrolik')),
    updated_at = now()
where keywords && array['main pump', 'pompa utama', 'pompa hidrolik']
  and id in (
    'a9bd0275-50ee-4e66-a9aa-da2dff844718',
    '0ab1e310-35f8-4f37-8ae5-6d8a87e1ef55',
    '15639790-d556-4dc9-86f2-1ebc08ac9edf',
    'eaab2207-53fd-4a62-a104-ee66f5bcf779',
    '7fd9fac3-f176-469b-832d-2534685451e4',
    'bad0b894-cebf-4e57-acb3-5fc934b94e4b',
    'e2756c62-a797-48ab-b9a4-e78ccea77752',
    '17ee5968-460d-4609-bb01-d367ff45f736',
    '77b75d05-0e8f-44df-a4dd-34a591852ed3',
    '808b7160-a8d8-4eeb-9a75-43c4f58e88b2',
    'd94f6bf5-7907-46d2-a7a6-59139ea7ebef',
    '88f0fd0d-4b69-4557-bb4b-a7349f5214cc',
    'b0e74c02-4c69-4df9-9768-97cc08397a30',
    '63d953e1-15e9-4db8-913e-2203c6e3c358',
    '3161643f-b43b-4c4d-94fe-f9405d771e30',
    '1c0c6cf8-e178-488b-b29b-d03712919d65',
    '403af223-fd05-4ff3-aff2-e6de63be0e42',
    'c76930d6-d862-4ed9-938b-c2fa4ef7cb28',
    '20d4e7be-ec3c-4abc-a840-b01cf069710d',
    '55a0f95d-9767-4048-933f-c682c2c47901',
    '94614898-c540-45e3-8809-eea5974a2903',
    '7e36ac92-c332-4654-b75a-1a67b149ac76',
    '6c2e3e38-b777-4bbb-8c63-4037733b0793',
    '3e92a8c5-8083-4fbc-b95e-5d30267c419c',
    '75e69126-4f46-4c48-8af4-6dd45bb35a57',
    '7f78fa6f-ac1c-4d3d-a9e6-68c55d1e02f5',
    'e911cc2d-8ec2-4430-8d95-b3568898b820',
    '866cb342-025e-4c12-b4d2-dd01aaca2f4b',
    '6eb1ea4e-4aff-4f72-af4a-0f79abf65ea3',
    '024719f2-61d4-4a27-812f-bcbcf58f7774',
    '884e5d6c-f77e-49a9-87f7-cf9eea486bd0',
    'e926a8dc-24ce-4de6-a722-fa8d599512b3',
    '5a43b33e-1858-4990-9bb7-9ebb32c58538',
    '1cf33474-cd24-49f7-896c-a26f02b4e33e',
    'f6b5f197-b028-483d-a6c1-1730990804af',
    '9d19cba6-f9f5-422f-a263-a0cee6441884',
    '98befa77-32e8-40db-9418-7b0a3dfd45f6',
    'b0c9164e-feac-47e8-bdd5-29a7f724c6ed',
    '6971960b-d497-428a-9e18-5b89520f197e'
  );

commit;
