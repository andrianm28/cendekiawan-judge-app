// DynamoDB store for audience voting, in the existing single table. Partitions: VOTECFG (one item),
// VOTE (one item per voter id: the conditional put is the one-vote-per-voter lock), VCODE (one-time codes),
// VIP (attempt counters per address and window). All tiny; a few hundred items at most.

import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import type { CastResult, VoteCodeRow, VoteConfig, VoteRecord, VoteStore } from './store'

const failed = (e: unknown, name: string) => typeof e === 'object' && e !== null && (e as { name?: string }).name === name

export function dynamoVoteStore(table: string, client = DynamoDBDocumentClient.from(new DynamoDBClient({}))): VoteStore {
  const items = async (pk: string, count = false) => {
    const out: Record<string, unknown>[] = []
    let n = 0
    let start: Record<string, unknown> | undefined
    do {
      const r = await client.send(new QueryCommand({
        TableName: table, KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': pk },
        ConsistentRead: true, ExclusiveStartKey: start, ...(count ? { Select: 'COUNT' } : {}),
      }))
      n += r.Count ?? 0
      if (!count) out.push(...(r.Items ?? []))
      start = r.LastEvaluatedKey
    } while (start)
    return count ? n : out
  }
  const wipe = async (pk: string) => {
    for (const i of (await items(pk)) as { sk: string }[]) await client.send(new DeleteCommand({ TableName: table, Key: { pk, sk: i.sk } }))
  }
  return {
    getConfig: async () => (await client.send(new GetCommand({ TableName: table, Key: { pk: 'VOTECFG', sk: 'config' }, ConsistentRead: true }))).Item?.value as VoteConfig | undefined,
    putConfig: async (c) => void (await client.send(new PutCommand({ TableName: table, Item: { pk: 'VOTECFG', sk: 'config', value: c } }))),
    castVote: async (v, code): Promise<CastResult> => {
      const vote = { TableName: table, Item: { pk: 'VOTE', sk: v.voterId, value: v }, ConditionExpression: 'attribute_not_exists(pk)' }
      if (code === undefined) {
        try {
          await client.send(new PutCommand(vote))
          return 'ok'
        } catch (e) {
          if (failed(e, 'ConditionalCheckFailedException')) return 'voted'
          throw e
        }
      }
      try {
        await client.send(new TransactWriteCommand({
          TransactItems: [
            { Put: vote },
            { Update: {
              TableName: table, Key: { pk: 'VCODE', sk: code },
              UpdateExpression: 'SET usedAt = :at',
              ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(usedAt)',
              ExpressionAttributeValues: { ':at': v.at },
            } },
          ],
        }))
        return 'ok'
      } catch (e) {
        if (failed(e, 'TransactionCanceledException')) {
          const reasons = (e as { CancellationReasons?: { Code?: string }[] }).CancellationReasons ?? []
          if (reasons[0]?.Code === 'ConditionalCheckFailed') return 'voted'
          if (reasons[1]?.Code === 'ConditionalCheckFailed') return 'bad_code'
        }
        throw e
      }
    },
    getVote: async (id) => (await client.send(new GetCommand({ TableName: table, Key: { pk: 'VOTE', sk: id }, ConsistentRead: true }))).Item?.value as VoteRecord | undefined,
    listVotes: async () => ((await items('VOTE')) as { value: VoteRecord }[]).map((i) => i.value),
    countVotes: async () => (await items('VOTE', true)) as number,
    addCodes: async (codes) => {
      for (const sk of codes) {
        try {
          await client.send(new PutCommand({ TableName: table, Item: { pk: 'VCODE', sk }, ConditionExpression: 'attribute_not_exists(pk)' }))
        } catch (e) {
          if (!failed(e, 'ConditionalCheckFailedException')) throw e
        }
      }
    },
    listCodes: async () => ((await items('VCODE')) as { sk: string; usedAt?: string }[]).map((i): VoteCodeRow => ({ code: i.sk, usedAt: i.usedAt })),
    hit: async (key, cap) => {
      try {
        await client.send(new UpdateCommand({
          TableName: table, Key: { pk: 'VIP', sk: key }, UpdateExpression: 'ADD n :one',
          ConditionExpression: 'attribute_not_exists(n) OR n < :cap', ExpressionAttributeValues: { ':one': 1, ':cap': cap },
        }))
        return true
      } catch (e) {
        if (failed(e, 'ConditionalCheckFailedException')) return false
        throw e
      }
    },
    clear: async () => { for (const pk of ['VOTE', 'VCODE', 'VIP']) await wipe(pk) },
    archive: async (id, snapshot) => void (await client.send(new PutCommand({ TableName: table, Item: { pk: 'VOTEARCHIVE', sk: id, value: JSON.stringify(snapshot) } }))),
  }
}
