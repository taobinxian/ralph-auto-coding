import { readFile, writeFile, mkdir } from "fs/promises";
import { existsSync } from "fs";
import { randomUUID, scryptSync, randomBytes } from "crypto";
import path from "path";
import type { User } from "@/types";

const DATA_DIR = path.join(process.cwd(), "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");

async function readUsersFile(): Promise<User[]> {
  if (!existsSync(USERS_FILE)) {
    return [];
  }
  const content = await readFile(USERS_FILE, "utf-8");
  return JSON.parse(content) as User[];
}

async function writeUsersFile(users: User[]): Promise<void> {
  if (!existsSync(DATA_DIR)) {
    await mkdir(DATA_DIR, { recursive: true });
  }
  await writeFile(USERS_FILE, JSON.stringify(users, null, 2), "utf-8");
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, hash] = storedHash.split(":");
  const derivedHash = scryptSync(password, salt, 64).toString("hex");
  return hash === derivedHash;
}

export async function getUsers(): Promise<User[]> {
  return readUsersFile();
}

export async function getUserByUsername(
  username: string
): Promise<User | undefined> {
  const users = await readUsersFile();
  return users.find((u) => u.username === username);
}

export async function createUser(
  username: string,
  password: string
): Promise<User> {
  const users = await readUsersFile();
  const newUser: User = {
    id: randomUUID(),
    username,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
  };
  users.push(newUser);
  await writeUsersFile(users);
  return newUser;
}
