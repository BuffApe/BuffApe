/** The inbox kind of a writer's request that an editor publish a record (`request_publish`). */
export const PUBLISH_REQUEST = 'publish_request';

/** What a request is about: the record, so publishing or deleting it resolves the request. */
export const requestRef = (itemId: string) => `${PUBLISH_REQUEST}:${itemId}`;
