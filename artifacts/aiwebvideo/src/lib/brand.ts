/**
 * The product's public identity. The single source of truth is shared with the server so a rename is one edit:
 * artifacts/api-server/src/lib/brand.ts. Storage keys, cookies and API paths keep their historical internal names
 * on purpose (renaming them would sign people out and lose their drafts); they are never shown to people.
 */
export { BRAND, withoutBrandPrefix } from '../../../api-server/src/lib/brand';
