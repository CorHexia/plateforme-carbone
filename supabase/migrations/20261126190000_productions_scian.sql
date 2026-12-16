-- A farm's productions follow the industry's classification: the North American
-- Industry Classification System, Canada 2022 version 1.0 (SCIAN / NAICS
-- Canada, Statistics Canada), subsectors 111 (Cultures agricoles) and 112
-- (Élevage et aquaculture). The list is the same for every organization.
--
--   dairy          112120  Élevage de bovins laitiers et production laitière
--   beef           112110  Élevage de bovins de boucherie, y compris l'exploitation de parcs d'engraissement
--   swine          1122    Élevage de porcs
--   poultry        1123    Élevage de volailles et production d'oeufs
--   sheep_goats    1124    Élevage de moutons et de chèvres
--   other_animals  1125, 1129  Aquaculture; autres types d'élevage (apiculture, chevaux, lapins…)
--   crops          1111    Culture de plantes oléagineuses et de céréales
--   vegetables     1112    Culture de légumes et de melons
--   fruits         1113    Culture de fruits et de noix
--   greenhouse     1114    Culture en serre et en pépinière, et floriculture
--   maple          111994  Production de sirop d'érable et d'autres produits de l'érable
--   other_crops    1119    Autres cultures agricoles (foin, tabac…), sauf l'érable
--
-- New: other_animals, vegetables, fruits, greenhouse, maple (acériculture, a
-- Canadian code of its own and a large production in Quebec) and other_crops.
-- No longer offered: horticulture (three SCIAN groups at once), mixed (a farm
-- simply has several productions) and other. A farm marked mixed or other
-- takes the productions its own livestock shows; one whose livestock says
-- nothing keeps its old code, still accepted here and shown as it was.

alter table public.farms drop constraint farms_production_types_check;

with herd as (
    select li.farm_id,
           array_agg(distinct case li.category_code
               when 'dairy_cattle' then 'dairy'
               when 'other_cattle' then 'beef'
               when 'swine' then 'swine'
               when 'breeding_swine' then 'swine'
               when 'poultry' then 'poultry'
               when 'laying_hens' then 'poultry'
               when 'sheep' then 'sheep_goats'
               when 'goats' then 'sheep_goats'
               else 'other_animals'  -- buffalo, horses, mules and asses, camels, deer, alpacas
           end) as codes
    from public.livestock_inventories li
    where li.head_count > 0
    group by li.farm_id
)
update public.farms f
set production_types = (
    select array_agg(distinct code order by code)
    from unnest(array_remove(array_remove(f.production_types, 'mixed'), 'other') || herd.codes) as code
)
from herd
where herd.farm_id = f.id and f.production_types && array['mixed', 'other'];

alter table public.farms add constraint farms_production_types_check check (production_types <@ array[
    'dairy', 'beef', 'swine', 'poultry', 'sheep_goats', 'other_animals',
    'crops', 'vegetables', 'fruits', 'greenhouse', 'maple', 'other_crops',
    -- Before 20261126190000: kept on the farms that have them, no longer offered.
    'horticulture', 'mixed', 'other'
]::text[]);

comment on column public.farms.production_types is
    'The farm''s productions, codes aligned with SCIAN / NAICS Canada 2022 (see migration 20261126190000_productions_scian).';
