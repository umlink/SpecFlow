import { isReadAccessFailure } from './client';

type ListReadState = {
  data: unknown;
  error: unknown;
  isFetching: boolean;
  isFetchNextPageError: boolean;
  isRefetchError: boolean;
};

export function listReadFeedback(query: ListReadState) {
  const error = query.error;
  const accessLost = isReadAccessFailure(error);
  const canKeepRows = !accessLost && query.data !== undefined;

  if (canKeepRows && query.isFetchNextPageError) {
    return { accessLost, pageError: null, refreshError: null, nextPageError: error };
  }
  if (canKeepRows && query.isRefetchError) {
    return {
      accessLost,
      pageError: null,
      refreshError: query.isFetching ? null : error,
      nextPageError: null,
    };
  }
  return { accessLost, pageError: error, refreshError: null, nextPageError: null };
}
