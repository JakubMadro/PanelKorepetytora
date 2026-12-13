import type { CreateUserRequest, PublicUser, UserStatus } from '@panel/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const key = ['admin', 'users'] as const;

export function useUsers() {
  return useQuery({
    queryKey: key,
    queryFn: async () => (await api<{ users: PublicUser[] }>('GET', 'admin/users')).users,
  });
}

export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateUserRequest) =>
      api<{ user: PublicUser }>('POST', 'admin/users', input),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
}

export function useResetPassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ login, temporaryPassword }: { login: string; temporaryPassword: string }) =>
      api<{ user: PublicUser }>('POST', `admin/users/${encodeURIComponent(login)}/reset-password`, {
        temporaryPassword,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
}

export function useSetUserStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ login, status }: { login: string; status: UserStatus }) =>
      api<{ user: PublicUser }>('POST', `admin/users/${encodeURIComponent(login)}/status`, {
        status,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
}

/** Trwałe usunięcie wyłączonego konta razem ze wszystkimi danymi korepetytora. */
export function useDeleteUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ login, confirmLogin }: { login: string; confirmLogin: string }) =>
      api<{ ok: true }>('POST', `admin/users/${encodeURIComponent(login)}/delete`, {
        confirmLogin,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
}

const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Losowe hasło tymczasowe, np. "aB3d-Xk9m-Qr7t-Wz2p" (bez mylących znaków 0/O, 1/l). */
export function generateTemporaryPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const chars = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
  return chars.match(/.{4}/g)!.join('-');
}
