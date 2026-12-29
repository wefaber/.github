import { findUser } from './db'

export function handler(req: any, db: any) {
  return findUser(db, req.query.id)
}
