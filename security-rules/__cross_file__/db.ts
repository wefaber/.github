// Deliberately vulnerable: the input arrives in route.ts and reaches SQL here. Never run.
export function findUser(db: any, id: string) {
  return db.unsafe('select * from users where id = ' + id)
}
