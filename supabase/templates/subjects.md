# Subjects of the e-mails

Written by `scripts/email-templates.mjs`: do not edit by hand. In the Supabase dashboard (Authentication → Emails → Templates),
each template takes its subject from here and its body from the file of the same name.

## Reset password (`recovery.html`)

```
{{$en := eq (printf "%v" .Data.locale) "en"}}{{if .Data.invitation}}{{if $en}}Your invitation to{{else}}Votre invitation à la{{end}}{{else}}{{if $en}}Choose a new password ·{{else}}Choisissez un nouveau mot de passe ·{{end}}{{end}} Plateforme Carbone
```

## Invite user (`invite.html`)

```
{{ if eq (printf "%v" .Data.locale) "en" }}Your access to Plateforme Carbone{{ else }}Votre accès à la Plateforme Carbone{{ end }}
```

## Magic link or OTP (`magic_link.html`)

```
{{ if eq (printf "%v" .Data.locale) "en" }}Your sign-in link · Plateforme Carbone{{ else }}Votre lien de connexion · Plateforme Carbone{{ end }}
```

## Confirm sign up (`confirmation.html`)

```
{{ if eq (printf "%v" .Data.locale) "en" }}Confirm your address · Plateforme Carbone{{ else }}Confirmez votre adresse · Plateforme Carbone{{ end }}
```

## Change email address (`email_change.html`)

```
{{ if eq (printf "%v" .Data.locale) "en" }}Confirm your new address · Plateforme Carbone{{ else }}Confirmez votre nouvelle adresse · Plateforme Carbone{{ end }}
```

## Reauthentication (`reauthentication.html`)

```
{{ if eq (printf "%v" .Data.locale) "en" }}Your confirmation code · Plateforme Carbone{{ else }}Votre code de confirmation · Plateforme Carbone{{ end }}
```
