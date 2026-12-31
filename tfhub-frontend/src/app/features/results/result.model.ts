export type ResultType = 'TRAINING' | 'COMPETITION';

export interface ResultResponse {
  id: number;
  athleteId: number;
  testId: number;
  resultDate: string;
  value: number;
  type: ResultType;
  testName: string;
  unit: string;
}

export interface ResultFilters {
  query: string;
  athleteId: string;
  testId: string;
  fromDate: string;
  toDate: string;
  type: ResultType | '';
  groupIds: number[];
  oldestFirst: boolean;
}

/** Results of whole groups of one date and test, and the number of all matching results. */
export interface ResultPage {
  results: ResultResponse[];
  total: number;
}

export interface CreateResultRequest {
  athleteId: number;
  testId: number;
  resultDate: string;
  value: number;
  type: ResultType;
}

export type UpdateResultRequest = CreateResultRequest;

export type ResultFormMode = 'CREATE' | 'EDIT';

export interface CreateMultipleResultsEntryRequest {
  athleteId: number;
  value: number;
}

export interface CreateMultipleResultsRequest {
  testId: number;
  resultDate: string;
  type: ResultType;
  results: CreateMultipleResultsEntryRequest[];
}

export interface CreateMultipleResultsResponse {
  createdCount: number;
  results: ResultResponse[];
}

export interface ResultRow extends ResultResponse {
  athleteName: string;
  canEdit: boolean;
}
