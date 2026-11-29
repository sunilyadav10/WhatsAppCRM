// Keeps supabase/templates/*.html in step with auth-templates.ts.
// Regenerate the files with: npm run email:templates

import { describe, expect, it } from 'vitest';

import { AUTH_TEMPLATES, renderAuthTemplate } from './auth-templates';

describe('Supabase auth email templates', () => {
  for (const template of AUTH_TEMPLATES) {
    it(`${template.file} matches the committed file`, async () => {
      await expect(renderAuthTemplate(template)).toMatchFileSnapshot(
        `../../../supabase/templates/${template.file}`,
      );
    });
  }

  it('keeps Supabase placeholders intact', () => {
    for (const template of AUTH_TEMPLATES) {
      const html = renderAuthTemplate(template);
      expect(html).toContain('{{ .SiteURL }}/brand/laurel.png');
      if (template.file === 'reauthentication.html') {
        expect(html).toContain('{{ .Token }}');
      } else {
        expect(html).toContain('href="{{ .ConfirmationURL }}"');
      }
      expect(html).not.toContain('&#123;');
    }
  });
});
