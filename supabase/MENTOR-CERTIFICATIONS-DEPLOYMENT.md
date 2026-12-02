# Deploy mentor application certifications

Migration `20261202000004_mentor_application_certifications.sql` adds certification evidence to the existing application records and creates the private `mentor-certifications` bucket. It builds on the mentor workflow and column grants through `20261201000001`. Existing drafts start with an empty certification list. The evidence rule applies when an application enters pending verification, including resubmissions. Existing reviews and approvals can continue through their current workflow.

1. Set the verified target Supabase project reference and preview the migration plan.

   ~~~powershell
   $skillSphereTargetRef = 'REPLACE_WITH_CONFIRMED_PROJECT_REF'
   npx --no-install supabase migration list --remote=$skillSphereTargetRef
   npx --no-install supabase db push --remote=$skillSphereTargetRef --dry-run --skip-vault
   ~~~

2. Review every version in the preview. A database push applies the pending migrations in its working directory together. If the preview includes unrelated versions that are being held back, stage a separate CLI working directory with `supabase/config.toml`, copies of the exact migration files already recorded on the target, and the certification migration. Add `--workdir` with that directory to the preview and push commands. Review later application of the earlier pending versions under their separate release plan, since applying them after this version requires an out-of-order migration. [Earlier release plan](../PRODUCTION-DEPLOYMENT-READINESS.md)

   Deploy the updated frontend and confirm its source commit on the Vercel production alias before applying this migration. The form and database must count GitHub and LinkedIn URLs only on their respective domains. A valid portfolio URL or an attached certificate is also sufficient. Apply only the reviewed plan and confirm that the certification version appears in the remote ledger.

   ~~~powershell
   npx --no-install supabase db push --remote=$skillSphereTargetRef --skip-vault
   npx --no-install supabase migration list --remote=$skillSphereTargetRef
   ~~~

3. Confirm that the migration created the private `mentor-certifications` bucket and the `require_mentor_application_evidence` trigger on `public.mentor_applications`. The existing Supabase URL and publishable key are sufficient. Certificate uploads become available after the migration.

4. Open `/mentor/apply` as a mentor with no saved draft. Confirm that the file picker appears in the existing Professional information card with the three link fields. Confirm that uploading creates the draft and saves the certificate, and that Submit saves any entered links. A single qualifying link or attached certificate meets the evidence rule. The existing skill selection requirement continues to apply.

5. Verify that the bucket is private. Check document access as the owner, an administrator, a different authenticated user and an unauthenticated user. Confirm that invalid links and incomplete uploads leave the form ineligible when there is no other evidence.

The application accepts PDF, JPG, JPEG and PNG files up to 10 MB each. Certificate decisions are separate from the overall competency decision. Mentors can read feedback on their application status screen. Use the existing competency workflow to reopen an application when the mentor needs to replace evidence. Rejected certificates and certificates awaiting clarification stay visible and require another qualifying item for resubmission.

An interrupted upload can be retried in the same form. Abandoning the form after the file reaches Storage can leave an unattached private object. Use the Storage API to remove an object once its path has been confirmed absent from the application's certification list.
