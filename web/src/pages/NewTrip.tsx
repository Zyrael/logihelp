import { useNavigate } from 'react-router';
import type { Trip } from '../../../shared/types';
import { api, errorText } from '../api';
import { useToast } from '../toast';
import { today } from '../util';

export function useGo() {
  const navigate = useNavigate();
  return (trip: Trip) => navigate(`/trips/${trip.id}`);
}

export function NewTripButton() {
  const go = useGo();
  const toast = useToast();
  async function create() {
    try {
      go(await api.post<Trip>('/api/trips', { date: today() }));
    } catch (e) {
      toast(errorText(e));
    }
  }
  return (
    <button type="button" className="ghost" onClick={create}>Новый рейс</button>
  );
}
