// DynamoDB backend of the finale KV layer. Same table as Round 1; every partition key starts with 'FIN#'.
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { finStore, type FinStore, type KV } from './store'

export function dynamoKV(table: string, client = DynamoDBDocumentClient.from(new DynamoDBClient({}))): KV {
  return {
    get: async (pk, sk) => (await client.send(new GetCommand({ TableName: table, Key: { pk, sk }, ConsistentRead: true }))).Item?.value,
    put: async (pk, sk, value) => void (await client.send(new PutCommand({ TableName: table, Item: { pk, sk, value } }))),
    del: async (pk, sk) => void (await client.send(new DeleteCommand({ TableName: table, Key: { pk, sk } }))),
    list: async (pk) => {
      const out: { pk: string; sk: string; value: unknown }[] = []
      let start: Record<string, unknown> | undefined
      do {
        const r = await client.send(new QueryCommand({
          TableName: table, KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': pk }, ExclusiveStartKey: start, ConsistentRead: true,
        }))
        out.push(...(r.Items ?? []).map((i) => ({ pk, sk: i.sk as string, value: i.value })))
        start = r.LastEvaluatedKey
      } while (start)
      return out
    },
  }
}

export const dynamoFinStore = (table: string): FinStore => finStore(dynamoKV(table))
