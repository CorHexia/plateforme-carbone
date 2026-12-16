-- Third-party verification of a practice's year, for information.
--
-- Next to the advisor's verification and the proof received, a year of
-- follow-up can record whether an outside body (an auditor, a verifier) has
-- verified the adoption, and whether it has given a proof (a report, a
-- certificate). Both are yes / no / pending like the other answers, and both
-- are information only: the adoption eligibility (private.derive_adoption_eligibility)
-- and the observed totals do not read them.

alter table public.farm_practice_years
    add column third_party_verified text check (third_party_verified in ('yes', 'no', 'pending')),
    add column third_party_proof text check (third_party_proof in ('yes', 'no', 'pending'));

comment on column public.farm_practice_years.third_party_verified is
    'Has a third party (auditor, verifier) verified the adoption that year? Information only: not used for eligibility.';
comment on column public.farm_practice_years.third_party_proof is
    'Has that third party given a proof (report, certificate)? Information only: not used for eligibility.';

-- farm_practice_years uses column-level grants: a column the app writes needs both.
grant insert (third_party_verified, third_party_proof) on public.farm_practice_years to authenticated;
grant update (third_party_verified, third_party_proof) on public.farm_practice_years to authenticated;
