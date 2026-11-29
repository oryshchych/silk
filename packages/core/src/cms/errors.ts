import { DomainError } from '../errors.ts';

export class CmsPageNotFoundError extends DomainError {
  constructor() {
    super('CMS_NOT_FOUND', 'Page not found');
  }
}
export class CmsSlugTakenError extends DomainError {
  constructor() {
    super('CMS_SLUG_TAKEN', 'This address is already used by another page');
  }
}
/** An active page needs text in at least one language. */
export class CmsEmptyError extends DomainError {
  constructor() {
    super('CMS_EMPTY', 'A published page needs text in at least one language');
  }
}
export class KeywordTakenError extends DomainError {
  constructor() {
    super('CMS_KEYWORD_TAKEN', 'This keyword already has a link in this language');
  }
}
export class KeywordTargetError extends DomainError {
  constructor() {
    super('CMS_KEYWORD_TARGET', 'The target product or category does not exist or is not shown');
  }
}
export class KeywordNotFoundError extends DomainError {
  constructor() {
    super('CMS_KEYWORD_NOT_FOUND', 'Keyword not found');
  }
}
export class TooManyKeywordsError extends DomainError {
  constructor() {
    super('CMS_KEYWORD_TOO_MANY', 'Too many keywords: delete an unused one first');
  }
}
