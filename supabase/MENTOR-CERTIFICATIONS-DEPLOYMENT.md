# Deploy mentor application certifications

Migration `20261202000004_mentor_application_certifications.sql` adds certification evidence to the existing application records and creates the private `mentor-certifications` bucket. It builds on the mentor workflow and column grants through `20261201000001`. Existing drafts start with an empty certification list. The evidence rule applies when an application enters pending verification, including resubmissions. Existing reviews and approvals can continue through their current workflow.

1. Set the verified target Supabase project reference and preview the migration plan.

   ~~~powershell
   $skillSphereTargetRef = 'REPLACE_WITH_CONFIRMED_PROJECT_REF'
   npx --no-install supabase migration list --remote=$skillSphereTargetRef
   npx --no-install supabase db push --remote=$skillSphereTargetRef --dry-run --skip-vault
   ~~~

2. Review every version in the preview. A database push applies the pending migrations in its working directory together. If the preview includes unrelated versions that are being held back, stage a separate CLI working directory with `supabase/config.toml`, copies of the exact migration files already recorded on the target, and the certification migration. Add `--workdir` with that directory to the preview and push commands. Review later application of the earlier pending versions under their separate release plan, since applying them after this version requires an out-of-order migration. [Earlier release plan](../PRODUCTION-DEPLOYMENT-READINESS.md)

   Apply the reviewed plan and confirm that the certification version appears in the remote ledger.

   ~~~powershell
   npx --no-install supabase db push --remote=$skillSphereTargetRef --skip-vault
   npx --no-install supabase migration list --remote=$skillSphereTargetRef
   ~~~

3. Deploy the matching application changes after the database migration. The existing Supabase URL and publishable key are sufficient. During the rollout, the earlier application form can still submit with a valid saved link.

4. Verify that the bucket is private. Check document access as the owner, an administrator, a different authenticated user and an unauthenticated user. Confirm that a valid saved link alone or an uploaded certificate alone meets the evidence rule and that submission fails without qualifying evidence. Skill selection continues to follow the existing application rules.

The application accepts PDF, JPG, JPEG and PNG files up to 10 MB each. Certificate decisions are separate from the overall competency decision. Mentors can read feedback on their application status screen. Use the existing competency workflow to reopen an application when the mentor needs to replace evidence. Rejected certificates and certificates awaiting clarification stay visible and require another qualifying item for resubmission.

An interrupted upload can be retried in the same form. Abandoning the form after the file reaches Storage can leave an unattached private object. Use the Storage API to remove an object once its path has been confirmed absent from the application's certification list.
